import { canCommitLiveAction, prepareListingCopy } from './policy.js';
import { classifyFailureCause, getRetryPolicy } from './contracts.js';
import { redactSecrets } from './security.js';
import {reconcileLatePublication,availabilityJobCurrent,availabilityIntent,isPublicationHeld,reapplyCurrentAvailabilityAfterStaleEffect} from './sales/inventory-runtime.js';
import {editJobCurrent,applyVerifiedEdit} from './sales/edit-requests.js';

const SUPPORTED_KINDS = new Set([
  'prepare-listing',
  'publish-listing',
  'sync-inbox',
  'reply-buyer',
  'update-listing',
  'edit-listing',
]);

/**
 * Worker síncrono padrão: prepara rascunhos locais de forma segura sem publicação externa.
 * Mantido para compatibilidade com chamadas síncronas e testes existentes.
 */
export function workOne(store) {
  if (store.getSetting('worker.paused', false)) return null;
  const job = store.claimNextJob({ kinds: ['prepare-listing'] });
  if (!job) return null;

  try {
    if (job.kind !== 'prepare-listing') throw new Error('Tipo de tarefa não suportado');
    const product = store.getProduct(job.productId);
    if (!product) throw new Error('Produto removido');
    const copy = prepareListingCopy(product, job.platform);
    const listing = store.saveListingDraft(product.id, job.platform, copy);
    store.setJobStatus(job.id, 'prepared');
    return { job: store.getJob(job.id), listing };
  } catch (error) {
    store.setJobStatus(job.id, 'failed', String(error.message));
    return { job: store.getJob(job.id), error: String(error.message) };
  }
}

export function workAll(store, limit = 30) {
  const results = [];
  for (let i = 0; i < limit; i++) {
    const r = workOne(store);
    if (!r) break;
    results.push(r);
  }
  return results;
}

/**
 * Fila persistente com suporte a pausa/retomada, recuperação pós-queda,
 * idempotência, pré-checagem anti-duplicidade e execução dos 5 tipos de tarefa.
 */
export class WorkerQueue {
  constructor({
    store,
    config = {},
    handlers = {},
    adapters = {},
    policy = null,
    negotiation = null,
    whatsapp = null,
    notifications = null,
    teachService = null,
    getPage = null,
    circuitBreakerThreshold = 3,
    circuitCooldownMs = 30_000,
  }) {
    if (!store) throw new Error('Store é obrigatório para o WorkerQueue.');
    this.store = store;
    this.config = config;
    this.handlers = handlers;
    this.adapters = adapters;
    this.policy = policy;
    this.negotiation = negotiation;
    this.whatsapp = whatsapp;
    this.notifications=notifications;
    this.teachService = teachService;
    this.getPage = getPage;
    this.circuitBreakerThreshold = circuitBreakerThreshold;
    this.circuitCooldownMs = circuitCooldownMs;
    this._circuitBreakers = new Map(); // `${platform}:${kind}` -> { failures, openUntil }
  }

  _circuitKey(platform, kind) {
    return `${platform}:${kind}`;
  }

  isCircuitOpen(platform, kind) {
    const entry = this._circuitBreakers.get(this._circuitKey(platform, kind));
    if (!entry || !entry.openUntil) return false;
    if (Date.now() >= entry.openUntil) {
      this._circuitBreakers.delete(this._circuitKey(platform, kind));
      return false;
    }
    return true;
  }

  resetCircuit(platform, kind) {
    this._circuitBreakers.delete(this._circuitKey(platform, kind));
  }

  _recordCircuitFailure(platform, kind) {
    const key = this._circuitKey(platform, kind);
    const prev = this._circuitBreakers.get(key) || { failures: 0, openUntil: null };
    const failures = prev.failures + 1;
    const openUntil = failures >= this.circuitBreakerThreshold ? Date.now() + this.circuitCooldownMs : null;
    this._circuitBreakers.set(key, { failures, openUntil });
    if (openUntil) {
      this.store.audit('worker.circuit_opened', { platform, kind, failures, cooldownMs: this.circuitCooldownMs });
    }
    return { failures, openUntil };
  }

  /**
   * Reconcilia tarefas em `awaiting_verification` antes de qualquer retentativa,
   * evitando republicação ou reenvio duplicado após queda de rede.
   */
  async reconcileAwaitingVerification({limit=Infinity,onProgress=()=>{}}={}) {
    const all=this.store.listJobs({status:'awaiting_verification'});
    const start=(this._reconciliationCursor||0)%Math.max(1,all.length);
    const waiting=[...all.slice(start),...all.slice(0,start)].slice(0,limit);
    this._reconciliationCursor=(start+waiting.length)%Math.max(1,all.length);
    const reconciled = [];
    for (const job of waiting) {
      onProgress();
      let alreadyDone = false;
      let confirmedAbsent = false;
      let externalUrl = null;
      if (typeof this.handlers.verifyOperation === 'function') {
        try {
          const check = await this.handlers.verifyOperation(job, { store: this.store });
          alreadyDone = check?.verified === true;
          confirmedAbsent = check?.confirmedAbsent === true && !alreadyDone;
          externalUrl = check?.externalUrl || null;
          if (job.kind === 'publish-listing' && !externalUrl) alreadyDone = false;
        } catch {
          // Falha de consulta não prova ausência.
          continue;
        }
      } else if (job.platform === 'lab' && job.kind === 'publish-listing' && this.adapters?.[job.platform]) {
        try {
          const page = await this._resolvePage(job);
          const product = job.productId ? this.store.getProduct(job.productId) : null;
          if (page && product) {
            const existing = await this.adapters[job.platform].listListings({ page });
            const match = existing.find(
              (item) => item.title && item.title.trim().toLowerCase() === product.title.trim().toLowerCase(),
            );
            if (match) {
              alreadyDone = true;
              externalUrl = match.url || null;
            }
          }
        } catch {
          // Mantém awaiting_verification se não foi possível confirmar.
          continue;
        }
      }

      if(job.kind==='update-listing'&&!availabilityJobCurrent(this.store,job)){
        if(alreadyDone){
          const recovery=this.store.transaction(()=>{
            this.store.setJobStatus(job.id,'completed','Efeito antigo reconciliado; verificada reconciliação da intenção mais recente.');
            const repair=reapplyCurrentAvailabilityAfterStaleEffect(this.store,job);
            this.store.recordEvidence({entityType:'job',entityId:job.id,action:'reconciled-stale-update-listing',status:'verified',details:{platform:job.platform,listingId:job.payload?.listingId,revision:job.payload?.revision,currentIntent:availabilityIntent(this.store,job.payload?.listingId),recovery:repair}});
            return repair;
          });
          reconciled.push({job:this.store.getJob(job.id),outcome:'superseded_verified',recovery});
        }else if(confirmedAbsent){
          this.store.setJobStatus(job.id,'cancelled','Solicitação obsoleta; ausência confirmada e atualização não repetida.');
          this.store.recordEvidence({entityType:'job',entityId:job.id,action:'reconciled-stale-update-listing',status:'confirmed_absent',details:{platform:job.platform,listingId:job.payload?.listingId,revision:job.payload?.revision,currentIntent:availabilityIntent(this.store,job.payload?.listingId)}});
          reconciled.push({job:this.store.getJob(job.id),outcome:'superseded_absent'});
        }else{
          reconciled.push({job:this.store.getJob(job.id),outcome:'still_uncertain'});
        }
        continue;
      }
      if (alreadyDone) {
        if (job.kind === 'publish-listing' && job.productId) {
          const draft = this.store.getListingByProductAndPlatform(job.productId, job.platform);
          if(draft){const listing=this.store.updateListingStatus(draft.id,'published',externalUrl);reconcileLatePublication(this.store,listing);}
          this.store.setJobStatus(job.id, 'published');
        } else {
          if(job.kind==='edit-listing')applyVerifiedEdit(this.store,job);
          if(job.kind==='update-listing'){
            const listing=this.store.getListing(job.payload?.listingId);
            const target=job.payload?.availability==='active'?'published':job.payload?.availability;
            if(listing&&listing.platform===job.platform&&listing.productId===job.productId&&['published','paused','sold'].includes(target))this.store.updateListingStatus(listing.id,target);
          }
          this.store.setJobStatus(job.id, 'completed');
          if(job.kind==='reply-buyer'&&job.payload?.messageId)this.store.setMessageDelivery?.(job.payload.messageId,'sent');
        }
        this.store.recordEvidence({entityType:'job',entityId:job.id,action:'reconciled',status:'verified',details:{platform:job.platform,externalUrl}});
        reconciled.push({ job: this.store.getJob(job.id), outcome: 'verified_done' });
      } else if (confirmedAbsent) {
        this.store.setJobStatus(job.id, 'queued', 'Ausência da ação anterior confirmada pelo verificador.');
        reconciled.push({ job: this.store.getJob(job.id), outcome: 'requeued' });
      } else {
        reconciled.push({ job: this.store.getJob(job.id), outcome: 'still_uncertain' });
      }
    }
    return reconciled;
  }

  /**
   * Recupera tarefas que ficaram presas em 'running' durante uma interrupção anterior.
   */
  recoverOnStartup({ maxAttempts = 5 } = {}) {
    return this.store.recoverInterruptedJobs({ maxAttempts });
  }

  isPaused() {
    return Boolean(this.store.getSetting('worker.paused', false));
  }

  pause(reason = 'Pausado manualmente') {
    this.store.setSetting('worker.paused', true);
    this.store.audit('worker.paused', { reason });
    return { paused: true, reason };
  }

  resume() {
    this.store.setSetting('worker.paused', false);
    this.store.audit('worker.resumed', {});
    return { paused: false };
  }

  getStatus() {
    const jobs = this.store.listJobs();
    const counts = { queued: 0, running: 0, prepared: 0, completed: 0, published: 0, failed: 0, needs_attention: 0, awaiting_verification:0,needs_teaching:0 };
    for (const j of jobs) {
      if (j.status in counts) counts[j.status] += 1;
    }
    return {
      paused: this.isPaused(),
      total: jobs.length,
      counts,
    };
  }

  async _notifySeller(text) {
    if(this.notifications){
      try{this.notifications.enqueue(text);}catch{this.store.audit('worker.notification_failed',{reason:'Não foi possível enfileirar notificação.'});}
      return;
    }
    if (this.whatsapp && this.whatsapp.status === 'connected' && this.whatsapp.authorizedSellerPhone) {
      try {
        await this.whatsapp.sendMessage(this.whatsapp.authorizedSellerPhone, text);
      } catch {
        // Não interrompe o fluxo principal se a notificação falhar.
      }
    }
  }

  _isOperationAllowed(platform, operation, jobPayload = {}) {
    if (platform === 'lab') return true;
    const homologations = this.store.getSetting('homologation.platforms', {}) || {};
    const platformOps = homologations[platform]?.homologatedOperations;
    const opHomologated = Array.isArray(platformOps) ? platformOps.includes(operation) : false;

    const approved = this.config.livePublishingEnabled === true && opHomologated && jobPayload.approved !== false;
    return canCommitLiveAction({
      platform,
      approved,
      validatedAdapter: opHomologated && jobPayload.validatedAdapter !== false,
      complianceApproved: opHomologated && jobPayload.complianceApproved !== false,
    });
  }

  async _resolvePage(job) {
    if (job.payload?.page) return job.payload.page;
    if (typeof this.getPage === 'function') {
      return await this.getPage(job.platform, job);
    }
    return null;
  }

  /**
   * Executa a próxima tarefa elegível da fila.
   */
  async processNext() {
    if (this.isPaused()) return null;

    const job = this.store.claimNextJob({eligible:j=>!this.isCircuitOpen(j.platform,j.kind)&&!(j.kind==='publish-listing'&&(isPublicationHeld(this.store,j.productId)||this.store.getListingByProductAndPlatform(j.productId,j.platform)?.status==='paused'))});
    if (!job) {
      const deferred=this.store.listJobs({status:'queued'}).find(j=>this.isCircuitOpen(j.platform,j.kind));
      return deferred ? {job:deferred,circuitOpen:true,reason:'Aguardando recuperação do executor.'} : null;
    }

    try {
      if (!SUPPORTED_KINDS.has(job.kind)) {
        throw new Error(`Tipo de tarefa não suportado: ${job.kind}`);
      }

      let outcome = null;
      if (job.kind === 'prepare-listing') {
        outcome = await this._handlePrepareListing(job);
      } else if (job.kind === 'publish-listing') {
        outcome = await this._handlePublishListing(job);
      } else if (job.kind === 'sync-inbox') {
        outcome = await this._handleSyncInbox(job);
      } else if (job.kind === 'reply-buyer') {
        outcome = await this._handleReplyBuyer(job);
      } else if (job.kind === 'update-listing') {
        outcome = await this._handleUpdateListing(job);
      }else if(job.kind==='edit-listing'){
        if(!editJobCurrent(this.store,job)){this.store.setJobStatus(job.id,'cancelled','Edição substituída ou produto vendido.');outcome={job:this.store.getJob(job.id),skipped:true};}
        else if(typeof this.handlers.editListing!=='function')outcome=this._finishExternal(job,{status:'assisted_required',reason:'Executor de edição indisponível.'},false);
        else {const result=await this.handlers.editListing(job);const verified=result?.status==='listing_edited'&&result?.verified===true;if(verified)applyVerifiedEdit(this.store,job);outcome=this._finishExternal(job,result,verified);}
      }
      this.resetCircuit(job.platform, job.kind);
      return outcome;
    } catch (error) {
      const msg = String(error?.message || error);
      const cause = classifyFailureCause(error);
      const retryPolicy = getRetryPolicy(cause);

      if (retryPolicy.countsForCircuit) {
        this._recordCircuitFailure(job.platform, job.kind);
      }

      let nextStatus = 'failed';
      // Uma exceção após início de operação externa não prova que ela não ocorreu.
      if (['publish-listing', 'reply-buyer', 'update-listing','edit-listing'].includes(job.kind)) {
        nextStatus = 'awaiting_verification';
      } else if (cause === 'auth_challenge') {
        nextStatus = 'needs_attention';
      } else if (cause === 'selector_changed') {
        nextStatus = 'needs_teaching';
      } else if (retryPolicy.retryable && job.attempts < retryPolicy.maxAttempts) {
        nextStatus =
          (job.kind === 'publish-listing' || job.kind === 'reply-buyer') && cause === 'network'
            ? 'awaiting_verification'
            : 'queued';
      }

      this.store.setJobStatus(job.id, nextStatus, msg);
      if(job.kind==='reply-buyer'&&job.payload?.messageId&&nextStatus==='awaiting_verification')this.store.setMessageDelivery?.(job.payload.messageId,nextStatus);
      this.store.recordEvidence({
        entityType: 'job',
        entityId: job.id,
        action: job.kind,
        status: nextStatus,
        details: redactSecrets({ error: msg, cause, attempts: job.attempts, retryable: retryPolicy.retryable }),
      });
      return { job: this.store.getJob(job.id), error: msg, cause };
    }
    return null;
  }

  // Retain explicit seller intent across a reconnect; never revive a stopped listing.
  promotePendingPublications() {
    if (this.isPaused() || !this.config.livePublishingEnabled) return [];
    const promoted=[];
    for(const job of this.store.listJobs({status:'prepared',kind:'prepare-listing'})){
      if(job.payload?.publishRequested!==true||isPublicationHeld(this.store,job.productId))continue;
      const product=this.store.getProduct(job.productId);
      const listing=this.store.getListingByProductAndPlatform(job.productId,job.platform);
      if(!product?.photos?.length||!listing||!['draft','prepared'].includes(listing.status)||listing.externalUrl)continue;
      if(this.store.getSetting('sales.confirmed-sold.'+job.productId,false))continue;
      if(this.store.listListings().some(l=>l.productId===job.productId&&l.status==='sold'))continue;
      if(!this._isOperationAllowed(job.platform,'publish',{})||!this._isOperationAllowed(job.platform,'uploadPhotos',{}))continue;
      if(this.store.getAccount(job.platform)?.status!=='connected')continue;
      if(!this.store.listSkills({platform:job.platform,operation:'publish'}).some(s=>s.status==='reviewed'))continue;
      const key='publish-intent:'+job.productId+':'+job.platform;
      if(this.store.getJobByIdempotencyKey(key)||this.store.listJobs({kind:'publish-listing',platform:job.platform}).some(j=>j.productId===job.productId))continue;
      promoted.push(this.store.addJob({productId:job.productId,platform:job.platform,kind:'publish-listing',idempotencyKey:key,payload:{approved:true}}));
    }
    return promoted;
  }

  async _handlePrepareListing(job) {
    const product = this.store.getProduct(job.productId);
    if (!product) throw new Error('Produto removido');
    const copyFn = this.policy?.prepareListingCopy || prepareListingCopy;
    const copy = job.platform === 'lab'
      ? {
          title: product.title,
          priceCents: product.priceCents,
          description: product.description,
          location: product.location,
          photos: [...product.photos],
          platform: 'lab',
        }
      : copyFn(product, job.platform);

    const existingDraft=this.store.getListingByProductAndPlatform(product.id,job.platform);
    const localEdit=existingDraft&&!existingDraft.externalUrl?this.store.getSetting('sales.edit.'+existingDraft.id,null):null;
    const listing = this.store.saveListingDraft(product.id, job.platform, {...copy,...(localEdit?.patch||{})});
    this.store.setJobStatus(job.id, 'prepared');
    this.store.recordEvidence({
      entityType: 'job',
      entityId: job.id,
      action: 'prepare-listing',
      status: 'prepared',
      details: { listingId: listing.id, platform: job.platform },
    });
    // A seller's explicit publish command starts both approved workflows automatically.
    // Readiness is established separately; never promote an unhomologated adapter.
    let publicationJob=null;
    if (job.payload?.publishRequested===true && !isPublicationHeld(this.store,product.id) && listing.status!=='paused'&&listing.status!=='sold'&&!this.store.getSetting('sales.confirmed-sold.'+product.id,false)&&this._isOperationAllowed(job.platform,'uploadPhotos',{})&&this._isOperationAllowed(job.platform,'publish',{}) &&
        this.store.getAccount(job.platform)?.status==='connected' && product.photos.length &&
        this.store.listSkills({platform:job.platform,operation:'publish'}).some(s=>s.status==='reviewed')) {
      publicationJob=this.store.addJob({productId:product.id,platform:job.platform,kind:'publish-listing',
        idempotencyKey:`publish-intent:${product.id}:${job.platform}`,payload:{approved:true}});
    }
    if(job.payload?.publishRequested===true && !publicationJob){
      const reason=isPublicationHeld(this.store,product.id)?'Publicações pausadas pelo vendedor.':this.store.getAccount(job.platform)?.status!=='connected'?'Conta não conectada.':
        !this._isOperationAllowed(job.platform,'publish',{})?'Publicação automática ainda não habilitada/homologada.':
        !product.photos.length?'Fotos necessárias.':'Procedimento de publicação ainda não validado.';
      this.store.recordEvidence({entityType:'listing',entityId:listing.id,action:'publish-pending',status:'needs_attention',details:{platform:job.platform,reason}});
      await this._notifySeller(job.platform.toUpperCase()+': '+product.title+' — rascunho salvo, não publicado. '+reason);
    }
    return { job: this.store.getJob(job.id), listing, publicationJob };
  }

  async _handlePublishListing(job) {
    const product = this.store.getProduct(job.productId);
    if (!product) throw new Error('Produto removido');

    // Pré-checagem local para evitar anúncio duplicado na mesma plataforma.
    const existingLocal = this.store.getListingByProductAndPlatform(product.id, job.platform);
    if(isPublicationHeld(this.store,product.id)){this.store.setJobStatus(job.id,'queued','Publicações pausadas pelo vendedor.');return {job:this.store.getJob(job.id),skipped:true};}
    if (this.store.getSetting('sales.confirmed-sold.'+product.id,false) ||
        ['paused','sold'].includes(existingLocal?.status)) {
      this.store.setJobStatus(job.id,'cancelled','Produto vendido ou anúncio pausado; publicação cancelada.');
      return {job:this.store.getJob(job.id),skipped:true};
    }
    if (existingLocal && existingLocal.status === 'published' && existingLocal.externalUrl) {
      this.store.setJobStatus(job.id, 'published');
      return { job: this.store.getJob(job.id), listing: existingLocal, deduplicated: true };
    }

    // Pré-checagem remota antes de retry (attempts > 1) via handler customizado.
    if (job.attempts > 1 && typeof this.handlers.checkExistingListing === 'function') {
      const remoteExisting = await this.handlers.checkExistingListing(job, { product, store: this.store });
      if (remoteExisting?.verified === true && remoteExisting?.externalUrl) {
        const draft = existingLocal || this.store.saveListingDraft(product.id, job.platform, product);
        const updated = this.store.updateListingStatus(draft.id, 'published', remoteExisting.externalUrl);
        reconcileLatePublication(this.store,updated);
        this.store.setJobStatus(job.id, 'published');
        this.store.recordEvidence({
          entityType: 'listing',
          entityId: updated.id,
          action: 'publish-deduplicated',
          status: 'published',
          details: { externalUrl: remoteExisting.externalUrl, attempts: job.attempts },
        });
        return { job: this.store.getJob(job.id), listing: updated, deduplicated: true };
      }
    }

    const allowed = this._isOperationAllowed(job.platform, 'publish', job.payload);
    if (!allowed) {
      const reason = 'Publicação ao vivo bloqueada: aguardando habilitação e homologação.';
      this.store.setJobStatus(job.id, 'needs_attention', reason);
      this.store.recordEvidence({
        entityType: 'job',
        entityId: job.id,
        action: 'publish-blocked',
        status: 'needs_attention',
        details: { platform: job.platform, reason },
      });
      return { job: this.store.getJob(job.id), blocked: true, reason };
    }

    const draft =
      existingLocal ||
      this.store.saveListingDraft(
        product.id,
        job.platform,
        job.platform === 'lab'
          ? { title: product.title, priceCents: product.priceCents, description: product.description, location: product.location, photos: [...product.photos], platform: 'lab' }
          : prepareListingCopy(product, job.platform),
      );

    let pubResult;
    if (typeof this.handlers.publishListing === 'function') {
      pubResult = await this.handlers.publishListing(job, { product, draft, store: this.store, config: this.config });
    } else if (job.platform === 'lab' && this.adapters?.[job.platform]) {
      const adapter = this.adapters[job.platform];
      const page = await this._resolvePage(job);
      const skill = job.payload?.skillId
        ? this.store.getSkill(job.payload.skillId)
        : this.store.listSkills({ platform: job.platform, operation: 'publish' }).find((s) => s.status === 'reviewed') || null;
      pubResult = await adapter.publish({
        page,
        product,
        draft: draft.data,
        skill,
        approved: true,
        validatedAdapter: true,
        complianceApproved: true,
        livePublishingEnabled: true,
        retryAfterFailure: job.attempts > 1,
      });
    } else {
      this.store.setJobStatus(job.id, 'needs_attention', 'Handler ou adaptador publishListing não conectado.');
      return { job: this.store.getJob(job.id), skipped: true };
    }

    if (pubResult?.blocked || pubResult?.status === 'assisted_required') {
      const reason = pubResult.reason || 'Verificação de segurança ou intervenção humana necessária.';
      this.store.setJobStatus(job.id, 'needs_attention', reason);
      this.store.recordEvidence({
        entityType: 'job',
        entityId: job.id,
        action: 'publish-assisted-required',
        status: 'needs_attention',
        details: { platform: job.platform, reason },
      });
      await this._notifySeller(`Atenção necessária na publicação de "${product.title}" (${job.platform}): ${reason}`);
      return { job: this.store.getJob(job.id), blocked: true, reason };
    }

    const externalUrl = pubResult?.listingUrl || pubResult?.externalUrl || null;
    if (!['published', 'already_published'].includes(pubResult?.status) || !externalUrl ||
        (pubResult.status === 'published' && pubResult.evidence?.verified !== true)) {
      return this._finishExternal(job, pubResult, false);
    }
    const listing = this.store.updateListingStatus(draft.id, 'published', externalUrl);
    reconcileLatePublication(this.store,listing);
    this.store.setJobStatus(job.id, 'published');
    this.store.recordEvidence({
      entityType: 'listing',
      entityId: listing.id,
      action: 'publish-listing',
      status: 'published',
      details: { externalUrl: listing.externalUrl, deduplicated: Boolean(pubResult?.deduplicated) },
    });
    await this._notifySeller(`Anúncio publicado em ${job.platform}: "${product.title}" (${externalUrl || 'sem URL'}).`);
    return {
      job: this.store.getJob(job.id),
      listing,
      deduplicated: Boolean(pubResult?.deduplicated),
    };
  }

  // Only explicit, verified results can complete external operations.
  _finishExternal(job, result, verified) {
    const blocked = result?.blocked || ['assisted_required', 'not_implemented', 'needs_human_approval'].includes(result?.status);
    const status = blocked ? 'needs_attention' : verified ? 'completed' : 'awaiting_verification';
    this.store.transaction(()=>{
      this.store.setJobStatus(job.id, status, status === 'completed' ? null : result?.reason || 'Resultado externo não confirmado.');
      if(job.kind==='reply-buyer'&&job.payload?.messageId)this.store.setMessageDelivery?.(job.payload.messageId,status==='completed'?'sent':status);
    });
    this.store.recordEvidence({
      entityType: 'job', entityId: job.id, action: job.kind, status,
      details: { platform: job.platform, resultStatus: result?.status ?? 'unknown', verified: status === 'completed',externalUrl:result?.listingUrl||null,messageExternalId:result?.messageExternalId||null },
    });
    return { job: this.store.getJob(job.id), result };
  }

  async _handleSyncInbox(job) {
    if (typeof this.handlers.syncInbox === 'function') {
      const result = await this.handlers.syncInbox(job, { store: this.store, config: this.config });
      return this._finishExternal(job, result, Number.isInteger(result?.synced) && result.synced >= 0 && !result.status && (job.platform==='lab'||result.verified===true));
    }

    const adapter = this.adapters?.[job.platform];
    if (!adapter) {
      this.store.setJobStatus(job.id, 'needs_attention', 'Handler ou adaptador syncInbox não conectado.');
      return { job: this.store.getJob(job.id), skipped: true };
    }

    const page = await this._resolvePage(job);
    const inbox = await adapter.readInbox({
      page,
      approved: true,
      validatedAdapter: true,
      complianceApproved: true,
      livePublishingEnabled: Boolean(this.config.livePublishingEnabled || job.platform === 'lab'),
    });

    if (job.platform!=='lab' && inbox?.verified!==true) return this._finishExternal(job,inbox,false);
    const threads = Array.isArray(inbox?.threads) ? inbox.threads : [];
    const processed = [];
    const defaultProduct = this.store.listProducts()[0] || null;

    for (const thread of threads) {
      if (!this.negotiation) continue;
      const productId = thread.productId || (job.platform === 'lab' ? job.productId || defaultProduct?.id : null);
      if (!productId) continue;
      if (job.platform !== 'lab' && (!thread.conversationExternalId || !thread.messageExternalId)) continue;

      const convExtId = String(thread.conversationExternalId || thread.externalId || `thread-${thread.index ?? 0}`);
      const msgExtId = String(thread.messageExternalId || `${convExtId}:${thread.preview || thread.body || ''}`);
      const bodyText = String(thread.body || thread.text || thread.preview || '').trim();
      if (!bodyText) continue;

      const processFn =
        this.negotiation.processIncomingBuyerMessage?.bind(this.negotiation) ||
        this.negotiation.processIncomingMessage?.bind(this.negotiation);
      if (!processFn) continue;

      const negRes = await processFn({
        platform: job.platform,
        conversationExternalId: convExtId,
        messageExternalId: msgExtId,
        productId,
        listingId: thread.listingId || null,
        buyerName: thread.buyerName || 'Comprador',
        buyerHandle: thread.buyerHandle || '',
        text: bodyText,
        approvedMinimumCents: job.payload?.approvedMinimumCents ?? null,
      });

      processed.push(negRes);
      if (!negRes.duplicated && negRes.reply) {
        this.store.addJob({
          productId,
          platform: job.platform,
          kind: 'reply-buyer',
          idempotencyKey: `reply:${negRes.conversation.id}:${msgExtId}`,
          payload: {
            conversationId: negRes.conversation.id,
            threadId: convExtId,
            text: negRes.reply,
          },
        });
      }
    }

    this.store.setJobStatus(job.id, 'completed');
    this.store.recordEvidence({
      entityType: 'job',
      entityId: job.id,
      action: 'sync-inbox',
      status: 'completed',
      details: { platform: job.platform, threadsRead: threads.length, processed: processed.length },
    });
    return { job: this.store.getJob(job.id), threadsRead: threads.length, processed };
  }

  async _handleReplyBuyer(job) {
    if (typeof this.handlers.replyBuyer === 'function') {
      const result = await this.handlers.replyBuyer(job, { store: this.store, config: this.config });
      return this._finishExternal(job, result, result?.status === 'sent' && result?.verified === true);
    }

    const adapter = this.adapters?.[job.platform];
    if (!adapter) {
      this.store.setJobStatus(job.id, 'needs_attention', 'Handler ou adaptador replyBuyer não conectado.');
      return { job: this.store.getJob(job.id), skipped: true };
    }

    const page = await this._resolvePage(job);
    const sendRes = await adapter.sendMessage({
      page,
      threadId: job.payload?.threadId || null,
      text: job.payload?.text || '',
      approved: true,
      validatedAdapter: true,
      complianceApproved: true,
      livePublishingEnabled: Boolean(this.config.livePublishingEnabled || job.platform === 'lab'),
    });

    if (sendRes?.blocked || sendRes?.status === 'assisted_required') {
      this.store.setJobStatus(job.id, 'needs_attention', sendRes.reason || 'Envio bloqueado por verificação.');
      return { job: this.store.getJob(job.id), blocked: true, reason: sendRes.reason };
    }

    if (sendRes?.status !== 'sent' || sendRes?.verified !== true) return this._finishExternal(job, sendRes, false);
    this.store.setJobStatus(job.id, 'completed');
    this.store.recordEvidence({
      entityType: 'job',
      entityId: job.id,
      action: 'reply-buyer',
      status: 'completed',
      details: { platform: job.platform, threadId: job.payload?.threadId, verified: Boolean(sendRes?.verified) },
    });
    return { job: this.store.getJob(job.id), result: sendRes };
  }

  async _handleUpdateListing(job) {
    if(job.payload?.revision!==undefined&&!availabilityJobCurrent(this.store,job)){this.store.setJobStatus(job.id,'cancelled','Solicitação substituída.');return {job:this.store.getJob(job.id),skipped:true};}
    if (typeof this.handlers.updateListing === 'function') {
      const result = await this.handlers.updateListing(job, { store: this.store, config: this.config });
      const verified=result?.status === 'availability_updated' && result?.verified === true;
      if(verified&&job.payload?.listingId&&['active','paused','sold'].includes(job.payload?.availability)){
        if(job.payload?.revision!==undefined&&!availabilityJobCurrent(this.store,job)){
          this.store.recordEvidence({entityType:'job',entityId:job.id,action:'update-listing-superseded',status:'verified',details:{listingId:job.payload.listingId,revision:job.payload.revision,currentIntent:availabilityIntent(this.store,job.payload.listingId)}});
        }else this.store.updateListingStatus(job.payload.listingId,job.payload.availability==='active'?'published':job.payload.availability);
      }
      return this._finishExternal(job,result,verified);
    }

    const adapter = this.adapters?.[job.platform];
    if (!adapter) {
      this.store.setJobStatus(job.id, 'needs_attention', 'Handler ou adaptador updateListing não conectado.');
      return { job: this.store.getJob(job.id), skipped: true };
    }

    const page = await this._resolvePage(job);
    const availability = job.payload?.availability || 'paused';
    const res = await adapter.updateAvailability({
      page,
      listingId: job.payload?.listingId,
      availability,
      approved: true,
      validatedAdapter: true,
      complianceApproved: true,
      livePublishingEnabled: Boolean(this.config.livePublishingEnabled || job.platform === 'lab'),
    });

    if (res?.status !== 'availability_updated' || res?.verified !== true) return this._finishExternal(job, res, false);
    if(job.payload?.revision!==undefined&&!availabilityJobCurrent(this.store,job)){
      this.store.recordEvidence({entityType:'job',entityId:job.id,action:'update-listing-superseded',status:'verified',details:{listingId:job.payload.listingId,revision:job.payload.revision,currentIntent:availabilityIntent(this.store,job.payload.listingId)}});
      return this._finishExternal(job,res,true);
    }
    if (job.payload?.listingId) {
      const mappedStatus = availability === 'active' ? 'published' : availability;
      if (['published', 'paused', 'sold'].includes(mappedStatus)) {
        this.store.updateListingStatus(job.payload.listingId, mappedStatus);
      }
    }

    this.store.setJobStatus(job.id, 'completed');
    this.store.recordEvidence({
      entityType: 'job',
      entityId: job.id,
      action: 'update-listing',
      status: 'completed',
      details: { platform: job.platform, listingId: job.payload?.listingId, availability },
    });
    return { job: this.store.getJob(job.id), result: res };
  }

  async processAll(limit = 30, {onProgress = () => {}} = {}) {
    const results = [];
    for (let i = 0; i < limit; i++) {
      const r = await this.processNext();
      onProgress();
      if (!r) break;
      results.push(r);
      if (r.circuitOpen) break;
    }
    return results;
  }
}

export function createWorker(options) {
  return new WorkerQueue(options);
}
