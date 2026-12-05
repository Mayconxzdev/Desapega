import PQueue from 'p-queue';
import { createOperationTracker } from './core/operation-state-machine.js';
import { canCommitLiveAction, prepareListingCopy } from './policy.js';
import { classifyFailureCause, classifyNormativeFailure, getRetryPolicy } from './contracts.js';
import { redactSecrets } from './security.js';
import { createMarketplaceAutomationPolicy } from './platforms/automation-policy.js';
import {reconcileLatePublication,availabilityJobCurrent,availabilityIntent,isPublicationHeld,reapplyCurrentAvailabilityAfterStaleEffect} from './sales/inventory-runtime.js';
import {editJobCurrent,applyVerifiedEdit} from './sales/edit-requests.js';
import { observeRemoteDraft } from './sales/remote-draft.js';

const SUPPORTED_KINDS = new Set([
  'prepare-listing',
  'publish-listing',
  'sync-inbox',
  'reply-buyer',
  'update-listing',
  'edit-listing',
]);

export const JOB_PRIORITIES = Object.freeze({
  'update-listing': 100,
  'reply-buyer': 80,
  'edit-listing': 70,
  'publish-listing': 60,
  'prepare-listing': 50,
  'sync-inbox': 30,
});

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
    store.setClaimedJobStatus(job, 'prepared');
    return { job: store.getJob(job.id), listing };
  } catch (error) {
    try{store.setClaimedJobStatus(job,'failed',String(error.message));}catch{store.abandonExpiredJob(job);}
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
    agents = null,
    config = {},
    handlers = {},
    adapters = {},
    policy = null,
    operationAuthorizationPolicy = null,
    negotiation = null,
    whatsapp = null,
    notifications = null,
    teachService = null,
    getPage = null,
    circuitBreakerThreshold = 3,
    circuitCooldownMs = 30_000,
    clock = Date.now,
    random = Math.random,
  }) {
    if (!store) throw new Error('Store é obrigatório para o WorkerQueue.');
    this.store = store;
    this.agents = agents;
    this.config = config;
    this.handlers = handlers;
    this.adapters = adapters;
    this.policy = policy;
    this.operationAuthorizationPolicy = operationAuthorizationPolicy??createMarketplaceAutomationPolicy({config,store});
    this.negotiation = negotiation;
    this.whatsapp = whatsapp;
    this.notifications=notifications;
    this.teachService = teachService;
    this.getPage = getPage;
    this.circuitBreakerThreshold = circuitBreakerThreshold;
    this.circuitCooldownMs = circuitCooldownMs;
    this.clock=clock;
    this.random=random;
    this.platformQueues = new Map();
    this.recentTransitions = [];
  }

  getPlatformQueue(platform = 'default') {
    const key = String(platform || 'default');
    if (!this.platformQueues.has(key)) {
      this.platformQueues.set(key, new PQueue({ concurrency: 1 }));
    }
    return this.platformQueues.get(key);
  }

  enqueueOnPlatform(platform, kind, taskFn, { signal } = {}) {
    const queue = this.getPlatformQueue(platform);
    const priority = JOB_PRIORITIES[kind] ?? 40;
    return queue.add(taskFn, { priority, ...(signal ? { signal } : {}) });
  }

  _recordTransition(job, finalState, history) {
    this.recentTransitions.push({
      jobId: job?.id ?? null,
      platform: job?.platform ?? null,
      kind: job?.kind ?? null,
      state: finalState,
      steps: history.length,
      at: new Date().toISOString(),
    });
    if (this.recentTransitions.length > 25) this.recentTransitions.shift();
  }

  _circuitKey(platform, kind) {
    return `worker.circuit.${platform}.${kind}`;
  }

  _circuitState(platform,kind) {
    const value=this.store.getSetting(this._circuitKey(platform,kind),null);
    return value&&Number.isSafeInteger(value.failures)&&value.failures>0&&Number.isSafeInteger(value.lastFailureAt)&&value.lastFailureAt>=0&&(value.openUntil===null||Number.isSafeInteger(value.openUntil))?value:null;
  }

  isCircuitOpen(platform, kind) {
    const entry=this._circuitState(platform,kind);
    // After cooldown, the existing per-platform claim permits only one probe.
    return Boolean(entry?.openUntil&&this.clock()<entry.openUntil);
  }

  resetCircuit(platform, kind) {
    if(this._circuitState(platform,kind))this.store.setSetting(this._circuitKey(platform,kind),null);
  }

  _recordCircuitFailure(platform, kind) {
    return this.store.transaction(()=>{
      const key=this._circuitKey(platform,kind),at=this.clock();
      const prev=this._circuitState(platform,kind);
      const recent=prev&&(prev.openUntil!==null||at-prev.lastFailureAt<=this.circuitCooldownMs*2);
      const failures=Math.min(1000,(recent?prev.failures:0)+1);
      const openUntil=failures>=this.circuitBreakerThreshold?at+this.circuitCooldownMs:null;
      const state={failures,openUntil,lastFailureAt:at};
      this.store.setSetting(key,state);
      if(openUntil)this.store.audit('worker.circuit_opened',{platform,kind,failures,cooldownMs:this.circuitCooldownMs});
      return state;
    });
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
    for (const candidate of waiting) {
      const job=this.store.claimReconciliation(candidate);
      if(!job)continue;
      const renewal=setInterval(()=>{try{this.store.renewReconciliation(job);}catch{}},15000);renewal.unref?.();
      try{
      onProgress();
      // Read-only MCP task scope is tied to the current reconciliation claim.
      let actionContext=null;
      try { if(this.agents)actionContext=this.agents.reconciliationContext(job); } catch { continue; }
      let alreadyDone = false;
      let confirmedAbsent = false;
      let externalUrl = null, messageExternalId = null;
      if (typeof this.handlers.verifyOperation === 'function') {
        try {
          const check = await this.handlers.verifyOperation(job, { store: this.store, actionContext });
          alreadyDone = check?.verified === true;
          confirmedAbsent = check?.confirmedAbsent === true && !alreadyDone;
          externalUrl = check?.externalUrl || null;
          messageExternalId = check?.messageExternalId || null;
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

      // The verifier may have awaited while another operation changed local state.
      // All status changes and resulting domain effects share one SQLite transaction.
      this.store.transaction(()=>{
      if(!this.store.reconciliationCurrent(job))return;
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
        return;
      }
      if (alreadyDone) {
        if (job.kind === 'publish-listing' && job.productId) {
          const draft = this.store.getListingByProductAndPlatform(job.productId, job.platform);
          if(draft){
            const listing=this.store.updateListingStatus(draft.id,'published',externalUrl);
            reconcileLatePublication(this.store,listing);
            this.store.emitDomainEvent?.({type:'ListingVerified',resourceId:listing.id,resourceVersion:Math.max(1,job.attempts||1),
              correlationId:job.id,payload:{platform:job.platform,productId:job.productId,externalUrl,reconciled:true}});
            void this._notifySeller(`Anúncio ativo em ${job.platform==='olx'?'OLX':'Facebook Marketplace'} — ${listing.data.title}\n${externalUrl}`, 'publish:' + job.id);
          }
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
        this.store.recordEvidence({entityType:'job',entityId:job.id,action:'reconciled',status:'verified',details:{platform:job.platform,externalUrl,attempt:job.attempts,verified:true,messageExternalId}});
        reconciled.push({ job: this.store.getJob(job.id), outcome: 'verified_done' });
      } else if (confirmedAbsent) {
        this.store.setJobStatus(job.id, 'queued', 'Ausência da ação anterior confirmada pelo verificador.');
        reconciled.push({ job: this.store.getJob(job.id), outcome: 'requeued' });
      } else {
        reconciled.push({ job: this.store.getJob(job.id), outcome: 'still_uncertain' });
      }
      });
      }finally{clearInterval(renewal);this.store.releaseReconciliation(job);}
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
    const queues = Object.fromEntries(
      [...this.platformQueues.entries()].map(([plat, q]) => [plat, { size: q.size, pending: q.pending }])
    );
    return {
      paused: this.isPaused(),
      total: jobs.length,
      counts,
      stateMachine: 'xstate-v5',
      queueEngine: 'p-queue',
      queues,
      recentTransitions: this.recentTransitions.slice(-10),
    };
  }

  async _notifySeller(text, key) {
    if(this.notifications){
      try{this.notifications.enqueue(text,key);}catch{this.store.audit('worker.notification_failed',{reason:'Não foi possível enfileirar notificação.'});}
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
    if(this.operationAuthorizationPolicy(platform,operation,{jobPayload})?.allowed!==true)return false;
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

    const job = this.store.claimNextJob({at:this.clock(),excludeRunningPlatforms:true,prioritize:true,eligible:j=>!this.isCircuitOpen(j.platform,j.kind)&&!(j.kind==='publish-listing'&&(isPublicationHeld(this.store,j.productId)||this.store.getListingByProductAndPlatform(j.productId,j.platform)?.status==='paused'))});
    if (!job) {
      const deferred=this.store.listJobs({status:'queued'}).find(j=>this.isCircuitOpen(j.platform,j.kind));
      return deferred ? {job:deferred,circuitOpen:true,reason:'Aguardando recuperação do executor.'} : null;
    }

    const renewal=setInterval(()=>{try{this.store.renewJobLease(job);}catch{/* fail closed at the next lease check */}},15000);
    renewal.unref?.();
    try {
      this.store.assertJobLease(job);
      if (!SUPPORTED_KINDS.has(job.kind)) {
        throw new Error(`Tipo de tarefa não suportado: ${job.kind}`);
      }

      const dispatch = async () => {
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
        if(!editJobCurrent(this.store,job)){this.store.setClaimedJobStatus(job,'cancelled','Edição substituída ou produto vendido.');outcome={job:this.store.getJob(job.id),skipped:true};}
        else if(typeof this.handlers.editListing!=='function')outcome=this._finishExternal(job,{status:'assisted_required',reason:'Executor de edição indisponível.'},false);
        else {const result=await this.handlers.editListing(job);this.store.assertJobLease(job);const verified=result?.status==='listing_edited'&&result?.verified===true;if(verified)applyVerifiedEdit(this.store,job);outcome=this._finishExternal(job,result,verified);}
      }
      return outcome;
      };
      const outcome = this.agents ? await this.agents.runJob(job,dispatch) : await dispatch();
      this.resetCircuit(job.platform, job.kind);
      return outcome;
    } catch (error) {
      const msg = String(error?.message || error);
      try{this.store.assertJobLease(job);}catch{
        this.store.abandonExpiredJob(job);
        return {job:this.store.getJob(job.id),staleClaim:true,error:msg};
      }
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

      if(nextStatus==='queued'){
        // Equal jitter around exponential delay; persist the deadline before releasing the claim.
        const delay=Math.round(retryPolicy.backoffMs*2**Math.max(0,job.attempts-1)*(0.5+this.random()));
        this.store.scheduleJobRetry(job,this.clock()+Math.max(1,delay),msg);
      }else this.store.setClaimedJobStatus(job, nextStatus, msg);
      if(job.kind==='reply-buyer'&&job.payload?.messageId&&nextStatus==='awaiting_verification')this.store.setMessageDelivery?.(job.payload.messageId,nextStatus);
      this.store.recordEvidence({
        entityType: 'job',
        entityId: job.id,
        action: job.kind,
        status: nextStatus,
        details: redactSecrets({ error: msg, cause, errorClass: classifyNormativeFailure(error), attempts: job.attempts, retryable: retryPolicy.retryable }),
      });
      if (typeof this.store.emitDomainEvent === 'function') {
        this.store.emitDomainEvent({
          type: nextStatus === 'awaiting_verification' ? 'EffectUncertain' : 'TechnicalFailure',
          resourceId: job.productId || job.id,
          resourceVersion: Math.max(1, job.attempts || 1),
          correlationId: job.id,
          payload: { platform: job.platform, kind: job.kind, cause, errorClass: classifyNormativeFailure(error), nextStatus },
        });
      }
      return { job: this.store.getJob(job.id), error: msg, cause };
    }finally{clearInterval(renewal);}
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
      if(!this.handlers.canPublishWithoutSkill?.(product,listing)&&!this.store.listSkills({platform:job.platform,operation:'publish'}).some(s=>s.status==='reviewed'))continue;
      const key='publish-intent:'+job.productId+':'+job.platform;
      const existing=this.store.getJobByIdempotencyKey(key);
      if(existing){
        // Only a recorded local preflight rejection may be automatically resumed.
        // A browser restriction or uncertain external effect never qualifies.
        if(existing.status==='needs_attention'&&existing.productId===product.id&&existing.platform===job.platform&&
          this._isOperationAllowed(job.platform,'publish',existing.payload)&&this._isOperationAllowed(job.platform,'uploadPhotos',existing.payload)){
          const resumed=this.store.resumePreflightBlockedPublication(existing.id);
          if(resumed)promoted.push(resumed);
        }
        continue;
      }
      if(this.store.listJobs({kind:'publish-listing',platform:job.platform}).some(j=>j.productId===job.productId))continue;
      promoted.push(this.store.addJob({productId:job.productId,platform:job.platform,kind:'publish-listing',idempotencyKey:key,payload:{approved:true},dependencies:[{jobId:job.id,requiredStatus:'prepared'}]}));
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
    this.store.setClaimedJobStatus(job, 'prepared');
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
        (this.handlers.canPublishWithoutSkill?.(product,listing)||this.store.listSkills({platform:job.platform,operation:'publish'}).some(s=>s.status==='reviewed'))) {
      publicationJob=this.store.addJob({productId:product.id,platform:job.platform,kind:'publish-listing',
        idempotencyKey:`publish-intent:${product.id}:${job.platform}`,payload:{approved:true},dependencies:[{jobId:job.id,requiredStatus:'prepared'}]});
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
    if(isPublicationHeld(this.store,product.id)){this.store.setClaimedJobStatus(job,'queued','Publicações pausadas pelo vendedor.');return {job:this.store.getJob(job.id),skipped:true};}
    if (this.store.getSetting('sales.confirmed-sold.'+product.id,false) ||
        ['paused','sold'].includes(existingLocal?.status)) {
      this.store.setClaimedJobStatus(job,'cancelled','Produto vendido ou anúncio pausado; publicação cancelada.');
      return {job:this.store.getJob(job.id),skipped:true};
    }
    if (existingLocal && existingLocal.status === 'published' && existingLocal.externalUrl) {
      this.store.setClaimedJobStatus(job, 'published');
      return { job: this.store.getJob(job.id), listing: existingLocal, deduplicated: true };
    }

    const allowed = this._isOperationAllowed(job.platform, 'publish', job.payload);
    if (!allowed) {
      const reason = this.operationAuthorizationPolicy(job.platform,'publish').reason||'Publicação ao vivo bloqueada: aguardando habilitação e homologação.';
      this.store.transaction(()=>{
        this.store.setClaimedJobStatus(job,'needs_attention',reason);
        this.store.recordEvidence({
          entityType:'job',entityId:job.id,action:'publish-blocked',status:'needs_attention',
          details:{platform:job.platform,reason,attempt:job.attempts,preflight:true},
        });
      });
      return { job: this.store.getJob(job.id), blocked: true, reason };
    }

    // Só consultar a plataforma para reconciliar retries depois da autorização efetiva.
    if (job.attempts > 1 && typeof this.handlers.checkExistingListing === 'function') {
      const remoteExisting = await this.handlers.checkExistingListing(job, { product, store: this.store });
      this.store.assertJobLease(job);
      if (remoteExisting?.verified === true && remoteExisting?.externalUrl) {
        const draft = existingLocal || this.store.saveListingDraft(product.id, job.platform, product);
        const updated = this.store.updateListingStatus(draft.id, 'published', remoteExisting.externalUrl);
        reconcileLatePublication(this.store,updated);
        this.store.setClaimedJobStatus(job, 'published');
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
      this.store.setClaimedJobStatus(job, 'needs_attention', 'Handler ou adaptador publishListing não conectado.');
      return { job: this.store.getJob(job.id), skipped: true };
    }

    this.store.assertJobLease(job);
    if (pubResult?.blocked || pubResult?.status === 'assisted_required') {
      if(this.store.getJobCommit?.(job))return this._finishExternal(job,pubResult,false);
      const reason = pubResult.reason || 'Verificação de segurança ou intervenção humana necessária.';
      this.store.setClaimedJobStatus(job, 'needs_attention', reason);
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
    this.store.setClaimedJobStatus(job, 'published');
    this.store.recordEvidence({
      entityType: 'listing',
      entityId: listing.id,
      action: 'publish-listing',
      status: 'published',
      details: { externalUrl: listing.externalUrl, deduplicated: Boolean(pubResult?.deduplicated) },
    });
    if (typeof this.store.emitDomainEvent === 'function') {
      this.store.emitDomainEvent({
        type: 'ListingVerified',
        resourceId: listing.id,
        resourceVersion: Math.max(1, job.attempts || 1),
        correlationId: job.id,
        payload: { platform: job.platform, productId: product.id, externalUrl: listing.externalUrl, deduplicated: Boolean(pubResult?.deduplicated) },
      });
    }
    await this._notifySeller(`Anúncio ativo em ${job.platform==='olx'?'OLX':job.platform==='facebook'?'Facebook Marketplace':job.platform} — ${product.title}\n${externalUrl}`, 'publish:' + job.id);
    return {
      job: this.store.getJob(job.id),
      listing,
      deduplicated: Boolean(pubResult?.deduplicated),
    };
  }

  // Only explicit, verified results can complete external operations.
  _finishExternal(job, result, verified) {
    this.store.assertJobLease(job);
    const blocked = result?.blocked || ['assisted_required', 'not_implemented', 'needs_human_approval'].includes(result?.status);
    const status = blocked ? (this.store.getJobCommit?.(job) ? 'awaiting_verification' : 'needs_attention') : verified ? 'completed' : 'awaiting_verification';
    this.store.transaction(()=>{
      const draft = status==='awaiting_verification'?observeRemoteDraft({store:this.store,config:this.config,job,result,
        authorize:(platform,op)=>this._isOperationAllowed(platform,op)}):null;
      this.store.setClaimedJobStatus(job, status, status === 'completed' ? null : result?.reason || 'Resultado externo não confirmado.');
      if(job.kind==='reply-buyer'&&job.payload?.messageId)this.store.setMessageDelivery?.(job.payload.messageId,status==='completed'?'sent':status);
      this.store.recordEvidence({
        entityType: 'job', entityId: job.id, action: job.kind, status,
        details: { platform: job.platform, attempt:job.attempts, resultStatus: result?.status ?? 'unknown', verified: status === 'completed',externalUrl:result?.listingUrl||null,listingStatus:result?.evidence?.listingStatus||null,messageExternalId:result?.messageExternalId||null,
          ...(draft?{draftActivationQueued:draft.activationQueued}:{}) },
      });
      if(draft&&!draft.activationQueued)void this._notifySeller(`${job.platform==='olx'?'OLX':'Facebook Marketplace'} deixou o anúncio como rascunho. A publicação está pendente.`, 'publish-draft:' + job.id);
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
      this.store.setClaimedJobStatus(job, 'needs_attention', 'Handler ou adaptador syncInbox não conectado.');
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

    this.store.assertJobLease(job);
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

      this.store.assertJobLease(job);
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

    this.store.setClaimedJobStatus(job, 'completed');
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
      this.store.setClaimedJobStatus(job, 'needs_attention', 'Handler ou adaptador replyBuyer não conectado.');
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

    this.store.assertJobLease(job);
    if (sendRes?.blocked || sendRes?.status === 'assisted_required') {
      this.store.setClaimedJobStatus(job, 'needs_attention', sendRes.reason || 'Envio bloqueado por verificação.');
      return { job: this.store.getJob(job.id), blocked: true, reason: sendRes.reason };
    }

    if (sendRes?.status !== 'sent' || sendRes?.verified !== true) return this._finishExternal(job, sendRes, false);
    this.store.setClaimedJobStatus(job, 'completed');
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
    if(job.payload?.revision!==undefined&&!availabilityJobCurrent(this.store,job)){this.store.setClaimedJobStatus(job,'cancelled','Solicitação substituída.');return {job:this.store.getJob(job.id),skipped:true};}
    if (typeof this.handlers.updateListing === 'function') {
      const result = await this.handlers.updateListing(job, { store: this.store, config: this.config });
      this.store.assertJobLease(job);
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
      this.store.setClaimedJobStatus(job, 'needs_attention', 'Handler ou adaptador updateListing não conectado.');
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

    this.store.assertJobLease(job);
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

    this.store.setClaimedJobStatus(job, 'completed');
    this.store.recordEvidence({
      entityType: 'job',
      entityId: job.id,
      action: 'update-listing',
      status: 'completed',
      details: { platform: job.platform, listingId: job.payload?.listingId, availability },
    });
    return { job: this.store.getJob(job.id), result: res };
  }

  async processAll(limit = 30, {onProgress = () => {},concurrency=1} = {}) {
    const results = [];
    const slots=Number(concurrency)>=2?2:1;
    const batchQueue = new PQueue({ concurrency: slots });
    for(let i=0;i<limit;){
      const count=Math.min(slots,limit-i);
      const tracker = createOperationTracker({ kind: 'batch', platform: 'multi' });
      tracker.send('VALIDATE');
      tracker.send('LEASE');
      tracker.send('EXECUTE');
      const batch=await Promise.all(Array.from({length:count},()=>batchQueue.add(async()=>{const r=await this.processNext();onProgress();return r;})));
      const worked=batch.filter(r=>r&&!r.circuitOpen);
      tracker.send(worked.length ? 'VERIFY_OK' : 'ASSISTED');
      if (worked.length) this._recordTransition(worked[0]?.job, tracker.state(), tracker.history());
      tracker.stop();
      results.push(...worked);i+=worked.length;
      if(!worked.length){const deferred=batch.find(r=>r?.circuitOpen);if(deferred)results.push(deferred);break;}
    }
    return results;
  }
}

export function createWorker(options) {
  return new WorkerQueue(options);
}
