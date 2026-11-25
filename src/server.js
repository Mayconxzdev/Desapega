import {setupReadiness} from './setup-readiness.js';
import { localBinding, isLocalRequest, takeBootSecret, handleBootRequest } from './runtime/local-http.js';
import { RuntimeHeartbeat } from './runtime/heartbeat.js';
import { RuntimeSupervisor } from './runtime/supervisor.js';
import { scheduleInboxPolls,inboxJobCurrent } from './runtime/inbox-scheduler.js';
import http from 'node:http';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appConfig, acquireInstanceLock } from './config.js';
import { Store } from './store.js';
import { TeachService } from './browser/teach-service.js';
import { LocalMcpIntegrations } from './integrations/local-mcp.js';
import { loadLabControls, updateLabControls, createSyntheticLabSkill } from './integrations/lab-controls.js';
import { verifiedFlaUiHelper } from './automation/native-file-dialog.js';
import { exportUiVisionLabMacro } from './integrations/uivision.js';
import { compileBrowserLearnSkill, importBrowserLearnWorkflow } from './integrations/browserlearn.js';
import { WorkerQueue, workAll } from './worker.js';
import { platforms } from './platforms/registry.js';
import { MarketplaceAdapter } from './platforms/adapters.js';
import { createMarketplaceAutomationPolicy } from './platforms/automation-policy.js';
import {OlxWorkerTransport} from './platforms/olx-worker-transport.js';
import { SALES_POLICY, getEffectivePolicy } from './policy.js';
import { CAPABILITIES, HybridAutomationEngine } from './automation/router.js';
import { uploadImage, getImagePath, resolvePhotoPaths } from './uploads.js';
import {NotificationRuntime} from './sales/notification-runtime.js';
import * as security from './security.js';
import { runDiagnostics } from './diagnostics.js';
import { createBackup, restoreBackup } from './backup.js';
import { createProvisioner } from './provisioner.js';
import { AiRouter } from './ai/router.js';
import { WhatsAppChannel } from './channels/whatsapp.js';
import { TelegramChannel } from './channels/telegram.js';
import {decideOffer,approvalReplyCurrent} from './sales/approval-runtime.js';
import {validateOutboundText} from './sales/buyer-reply.js';
import {factReplyCurrent,previousFactReply} from './sales/fact-runtime.js';
import {requestAvailability,availabilityJobCurrent,isPublicationHeld} from './sales/inventory-runtime.js';
import {requestListingEdit,editJobCurrent} from './sales/edit-requests.js';
import { SalesNlpProcessor } from './sales/nlp.js';
import { NegotiationEngine } from './sales/negotiation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uiRoot = path.resolve(__dirname, 'ui');
const frontendDistRoot = path.resolve(__dirname, '..', 'frontend', 'dist');

const legacyAssets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/lab': ['lab.html', 'text/html; charset=utf-8'],
  '/main.css': ['main.css', 'text/css; charset=utf-8'],
  '/main.js': ['main.js', 'text/javascript; charset=utf-8'],
  '/lab.js': ['lab.js', 'text/javascript; charset=utf-8'],
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const json = (res, status, obj) => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(obj));
};

async function bodyOf(req) {
  const max = 9 * 1024 * 1024;
  let size = 0;
  const buf = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new HttpError('Solicitação maior que 9 MB', 413);
    buf.push(chunk);
  }
  const raw = Buffer.concat(buf).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError('JSON inválido');
  }
}

function ensureLocal(req, config) {
  if (!isLocalRequest(req, config.port)) throw new HttpError('Acesso não autorizado.', 403);
}

function safeDistFile(distRoot, routePath) {
  const rel = routePath === '/' ? 'index.html' : routePath.replace(/^\/+/, '');
  const resolved = path.resolve(distRoot, rel);
  if (!resolved.startsWith(distRoot + path.sep) && resolved !== distRoot) return null;
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved;
  return null;
}

/**
 * Cria a aplicação HTTP local do Desapega Hybrid integrando Store, Worker,
 * Teach Studio, IA, Diagnósticos, Backups, WhatsApp, Telegram e Motor de Negociação.
 */
export function createApplication(config = appConfig(), deps = {}) {
  config.host = localBinding(config.host);
  const bootSecret = takeBootSecret();
  const sessionToken = randomBytes(32).toString('hex');
  const store = deps.store ?? new Store(config.dataDir);
  const browserPolicy=createMarketplaceAutomationPolicy({config,store});
  const olxTransport=deps.olxTransport??new OlxWorkerTransport({store,config});
  // OAuth is a distinct, scoped transport; browser policy remains unchanged.
  const operationAuthorizationPolicy=(platform,operation)=>{const browser=browserPolicy(platform,operation);return browser.allowed?browser:platform==='olx'&&olxTransport.supports(operation)?{allowed:true,mode:'official-api'}:browser;};
  loadLabControls(config,store);
  const aiRouter = deps.aiRouter ?? new AiRouter({ store, dataDir: config.dataDir });
  const engine = deps.engine ?? new HybridAutomationEngine({ config, aiRouter, store });
  const teach = deps.teach ?? new TeachService(store, config, { engine });
  const localMcp = new LocalMcpIntegrations({dataDir:config.dataDir,enabled:config.localMcpEnabled===true});
  const whatsapp =
    deps.whatsapp ??
    new WhatsAppChannel({ store, security, dataDir: config.dataDir });
  const telegram =
    deps.telegram ??
    new TelegramChannel({ store, security, dataDir:config.dataDir });
  const notifications=new NotificationRuntime({store,whatsapp,telegram});
  const negotiation = deps.negotiation ?? new NegotiationEngine({ store, whatsapp, aiRouter, notifications });

  const adapterCache = new Map();
  const activeConnectPromises = new Map();
  const getAdapter = (platformId) => {
    if (deps.getAdapter) return deps.getAdapter(platformId);
    if (!adapterCache.has(platformId)) {
      adapterCache.set(
        platformId,
        new MarketplaceAdapter(platformId, { config, security, store, engine, dataDir: config.dataDir, operationAuthorizationPolicy:browserPolicy }),
      );
    }
    return adapterCache.get(platformId);
  };

  const isLiveMarketplaceEnabled=()=>{
    if(!config.livePublishingEnabled)return false;
    const homologations=store.getSetting('homologation.platforms',{})||{};
    return ['olx','facebook'].some(platform=>{
      if(store.getAccount(platform)?.status!=='connected')return false;
      const operations=homologations[platform]?.homologatedOperations;
      return Array.isArray(operations)&&operations.some(operation=>
        ['publish','readInbox','sendMessage','editListing','updateAvailability','uploadPhotos'].includes(operation)&&
        operationAuthorizationPolicy(platform,operation).allowed);
    });
  };

  // Authorization comes from the local approved configuration, never from arbitrary job payload.
  const runOperation = async (job, operation, input = {}) => {
    if(job.platform!=='lab'){
      const policy=browserPolicy(job.platform,operation);
      if(!policy.allowed)return {status:'assisted_required',blocked:true,reason:policy.reason,reasonCode:policy.reasonCode};
    }
    const adapter = getAdapter(job.platform);
    const saved = store.getAccountSession(job.platform);
    const ops = store.getSetting('homologation.platforms', {})?.[job.platform]?.homologatedOperations;
    const homologatedOperations = Array.isArray(ops) ? ops : [];
    const authorized = Boolean(config.livePublishingEnabled && homologatedOperations.includes(operation)&&store.getAccount(job.platform)?.status==='connected');
    if (job.platform !== 'lab' && !authorized) {
      return {status:'assisted_required',reason:'Operação não homologada ou desabilitada.'};
    }
    return adapter.runAuthenticatedOperation(operation, {
      ...input,
      storageStatePath:saved?.storageStatePath || null,
      authorization:{approved:authorized,validatedAdapter:authorized,complianceApproved:authorized,
        livePublishingEnabled:authorized,homologatedOperations},
    });
  };

  const workerHandlers = {
    canPublishWithoutSkill(product,draft){return (draft.platform==='olx'&&olxTransport.canPublish(product,draft))||['olx','facebook'].includes(draft.platform)&&['prepareForm','uploadPhotos','publish'].every(op=>browserPolicy(draft.platform,op).allowed);},
    async verifyOperation(job) {
      if(job.platform==='olx'&&config.livePublishingEnabled){const apiResult=await olxTransport.verify(job);if(apiResult!==null)return apiResult;}
      if(job.platform==='lab')return {verified:false};
      const operation={'publish-listing':'publish','reply-buyer':'sendMessage','update-listing':'updateAvailability','edit-listing':'editListing'}[job.kind];
      if(!operation)return {verified:false};
      const policy=browserPolicy(job.platform,operation);
      if(!policy.allowed)return {verified:false,reason:policy.reason};
      const ops=store.getSetting('homologation.platforms',{})?.[job.platform]?.homologatedOperations;
      if(!config.livePublishingEnabled||!ops?.includes(operation)||store.getAccount(job.platform)?.status!=='connected')return {verified:false};
      const evidence=store.listEvidence({entityType:'job',entityId:job.id,limit:100});
      const commit=store.getJobCommit(job)??(!evidence.some(e=>e.action==='commit-started'&&Number.isSafeInteger(e.details?.attempt))&&job.attempts===1?evidence.find(e=>e.action==='commit-started'&&e.details?.attempt===undefined):null);
      if(!commit)return {verified:false};
      const opts={storageStatePath:store.getAccountSession(job.platform)?.storageStatePath,authorization:{livePublishingEnabled:true,homologatedOperations:ops}};
      if(operation==='publish'){
        const proof=evidence.find(e=>e.action==='publish-listing'&&e.details?.externalUrl&&(e.details?.attempt===job.attempts||(commit.details?.attempt===undefined&&job.attempts===1&&e.details?.attempt===undefined)));
        if(!proof||!commit.details?.title||!Number.isSafeInteger(commit.details?.priceCents))return {verified:false};
        Object.assign(opts,{listingUrl:proof.details.externalUrl,title:commit.details.title,priceCents:commit.details.priceCents});
      }else if(operation==='sendMessage'){
        const conv=store.getConversation(job.payload?.conversationId);
        const listing=conv?.listingId?store.getListing(conv.listingId):null;
        if(!conv||!listing||conv.platform!==job.platform||listing.platform!==job.platform||listing.productId!==job.productId)return {verified:false};
        const previousReply=previousFactReply(store,job);
        if(job.payload?.priorReplyJobId&&!previousReply)return {verified:false};
        Object.assign(opts,{threadId:conv.externalId,listingUrl:listing.externalUrl,sourceMessageId:job.payload?.sourceMessageId,text:job.payload?.body,previousReply});
      }else{
        const listing=store.getListing(job.payload?.listingId);
        if(!listing||listing.platform!==job.platform||listing.productId!==job.productId)return {verified:false};
        Object.assign(opts,{listingUrl:listing.externalUrl,availability:job.payload?.availability,patch:job.payload?.patch});
      }
      const adapter=getAdapter(job.platform);
      return typeof adapter.verifyExternalOperation==='function'?adapter.verifyExternalOperation(operation,opts):{verified:false};
    },
    async publishListing(job, { product, draft }) {
      const skill = job.payload?.skillId ? store.getSkill(job.payload.skillId) :
        store.listSkills({platform:job.platform,operation:'publish'}).find(s=>s.status==='reviewed');
      if (skill && (skill.platform !== job.platform || skill.operation !== 'publish' || skill.status !== 'reviewed')) {
        return {status:'assisted_required',reason:'Procedimento incompatível ou não revisado.'};
      }
      const beforeCommit=async()=>{if(isPublicationHeld(store,product.id)||store.getSetting('sales.confirmed-sold.'+product.id,false)||store.getListing(draft.id)?.status==='paused')throw Error('Venda ou pausa confirmada antes da publicação.');store.beginJobCommit(job,{listingId:draft.id,title:draft.data.title,priceCents:draft.data.priceCents});};
      if(job.platform==='olx'&&config.livePublishingEnabled&&!browserPolicy('olx','publish').allowed&&store.getSetting('homologation.platforms',{})?.olx?.homologatedOperations?.includes('uploadPhotos')){const apiResult=await olxTransport.publish(job,{product,draft,beforeCommit});if(apiResult!==null)return apiResult;}
      // Browser fallback is allowed only before any API commit and under its own scoped policy.
      if(!browserPolicy(job.platform,'publish').allowed)return {status:'assisted_required',reason:'Nenhum transporte de publicação configurado para este aparelho.'};
      return runOperation(job,'publish',{product,draft:{...draft.data,photos:resolvePhotoPaths(config.dataDir,product.photos)},skill,beforeCommit});
    },
    async syncInbox(job) {
      if(!inboxJobCurrent(store,config,job))return {status:'assisted_required',reason:'Escopo ou inventário da leitura mudou.'};
      const result = await runOperation(job,'readInbox');
      store.assertJobLease(job);
      if(!inboxJobCurrent(store,config,job)||job.platform!=='lab'&&!browserPolicy(job.platform,'readInbox').allowed)return {status:'assisted_required',reason:'Autorização ou sessão mudou durante a leitura.'};
      if (result?.status) return result;
      if(job.platform!=='lab' && result?.verified!==true) return {status:'assisted_required',reason:'Caixa de entrada ainda sem prova de leitura.'};
      const threads = Array.isArray(result?.threads) ? result.threads : [];
      let synced = 0;
      for (const msg of threads) {
        store.assertJobLease(job);
        if(!inboxJobCurrent(store,config,job)||job.platform!=='lab'&&!browserPolicy(job.platform,'readInbox').allowed)return {status:'assisted_required',reason:'Escopo da leitura mudou durante o processamento.'};
        if (!msg.productId || !msg.conversationExternalId || !msg.messageExternalId || !msg.text) continue;
        const outcome = await negotiation.processIncomingBuyerMessage({
          platform:job.platform,conversationExternalId:msg.conversationExternalId,
          messageExternalId:msg.messageExternalId,productId:msg.productId,listingId:msg.listingId || null,
          buyerName:msg.buyerName || 'Comprador',buyerHandle:msg.buyerHandle || '',text:msg.text,
          enqueueReply:job.platform==='lab'||getEffectivePolicy(store).autoReplyEnabled,
        });
        if(!outcome.duplicated)synced++;
      }
      return job.platform==='lab'?{synced}:{synced,verified:true,verifiedThreads:result.verifiedThreads,unverifiedThreads:result.unverifiedThreads};
    },
    async replyBuyer(job) {
      if(job.productId&&store.getSetting('sales.confirmed-sold.'+job.productId,false))return {status:'assisted_required',reason:'Venda já confirmada; resposta anterior não deve ser enviada.'};
      const conv = job.payload?.conversationId ? store.getConversation(job.payload.conversationId) : null;
      const listing=conv?.listingId?store.getListing(conv.listingId):null;
      if(job.platform!=='lab' && (!conv||conv.platform!==job.platform||!listing||listing.platform!==job.platform||listing.productId!==conv.productId||listing.status!=='published')) return {status:'assisted_required',reason:'Vínculo anúncio/conversa não confirmado.'};
      if(job.payload?.automatic&&job.platform!=='lab'&&!getEffectivePolicy(store).autoReplyEnabled)return {status:'assisted_required',reason:'Atendimento automático desativado pelo vendedor.'};
      const sourceMessageId=job.payload?.sourceMessageId;
      const quoteCurrent=()=>{const counter=job.payload?.sellerCounterCents;const quote=job.payload?.negotiationQuoteCents??counter;if(quote===undefined)return true;const product=store.getProduct(job.productId),current=conv?.listingId?store.getListing(conv.listingId):null;const price=current?.data?.priceCents??product?.priceCents;return Boolean(conv&&product)&&Number.isSafeInteger(quote)&&quote>0&&(Number.isSafeInteger(product.minPriceCents)&&product.minPriceCents>0?quote>=product.minPriceCents:counter!==undefined)&&quote<=price&&quote<=product.priceCents&&store.listMessages(conv.id,500).filter(m=>m.direction==='inbound').at(-1)?.externalId===sourceMessageId;};
      if(!factReplyCurrent(store,job))return {status:'assisted_required',reason:'Informação do vendedor substituída.'};
      if(!quoteCurrent())return {status:'assisted_required',reason:'Proposta de preço substituída ou fora da faixa vigente.'};
      if(!approvalReplyCurrent(store,job))return {status:'assisted_required',reason:'Decisão do vendedor substituída ou não confirmada.'};
      try{validateOutboundText(job.payload?.body??job.payload?.text);}catch(e){return {status:'assisted_required',reason:e.message};}
      if(job.platform!=='lab' && !store.listMessages(conv.id,500).some(m=>m.externalId===sourceMessageId&&m.direction==='inbound')) return {status:'assisted_required',reason:'Mensagem original não identificada.'};
      const previousReply=previousFactReply(store,job);
      if(job.payload?.priorReplyJobId&&!previousReply)return {status:'assisted_required',reason:'Envio anterior não confirmado.'};
      return runOperation(job,'sendMessage',{threadId:conv?.externalId || job.payload?.conversationExternalId,previousReply,
        listingUrl:listing?.externalUrl,sourceMessageId,text:job.payload?.body ?? job.payload?.text ?? '',
        beforeCommit:async()=>{if(!factReplyCurrent(store,job))throw Error('Informação do vendedor substituída antes do envio.');if(!quoteCurrent()||!approvalReplyCurrent(store,job))throw Error('Proposta substituída antes do envio.');if(store.getSetting('sales.confirmed-sold.'+job.productId,false))throw Error('Venda confirmada antes do envio.');store.beginJobCommit(job,{conversationId:conv?.id});}});
    },
    async editListing(job){
      const listing=store.getListing(job.payload?.listingId);
      if(!listing?.externalUrl||!editJobCurrent(store,job))return {status:'assisted_required',reason:'Edição não corresponde à solicitação atual.'};
      return runOperation(job,'editListing',{listingId:listing.id,listingUrl:listing.externalUrl,patch:job.payload.patch,beforeCommit:async()=>{if(!editJobCurrent(store,job))throw Error('Edição substituída.');store.beginJobCommit(job,{listingId:listing.id});}});
    },
    async updateListing(job) {
      const listing=store.getListing(job.payload?.listingId);
      if(job.platform!=='lab'&&(!listing||listing.platform!==job.platform||listing.productId!==job.productId||!listing.externalUrl))return {status:'assisted_required',reason:'Anúncio externo não identificado.'};
      if(!availabilityJobCurrent(store,job))return {status:'assisted_required',reason:'Solicitação de disponibilidade substituída.'};
      return runOperation(job,'updateAvailability',{listingId:job.payload?.listingId,listingUrl:listing?.externalUrl,availability:job.payload?.availability,
        beforeCommit:async()=>{if(!availabilityJobCurrent(store,job))throw Error('Solicitação substituída antes da confirmação.');store.beginJobCommit(job,{listingId:listing?.id});}});
    },
  };

  const worker = deps.worker ?? new WorkerQueue({ store, config, handlers: workerHandlers, whatsapp,notifications,operationAuthorizationPolicy });
  const workerConcurrency=()=>engine.hardwareProfile?.maxConcurrentBrowsers>=2&&os.freemem()>=2500*1024**2?2:1;
  const nlp = deps.nlp ?? new SalesNlpProcessor({ store, aiRouter, worker, notifications });
  const provisioner = deps.provisioner ?? createProvisioner({ store, config });

  let lastDiagnostics = null;
  let workerTimer = null;
  let syncTimer = null;
  const supervisor = new RuntimeSupervisor({ audit: (event, details) => store.audit(event, details) });
  // Only a packaged sidecar is monitored by the Tauri owner.
  const heartbeat = process.env.DESAPEGA_PACKAGED==='1' ? new RuntimeHeartbeat({dataDir:config.dataDir,shouldPulse:()=>!supervisor.status().recoveryRequired,onError:reason=>store.audit('runtime.heartbeat_failed',{reason})}) : null;
  let nextReconciliationAt=0;

  // Conecta mensagens recebidas do vendedor no WhatsApp e Telegram ao processador NLP
  whatsapp.onMessage(async (msg) => {
    if (!msg.isAuthorizedSeller) return;
    const result = await nlp.handleSellerMessage({
      senderKey: `wa:${whatsapp.dedicatedMode===false?whatsapp.connectedPhone:whatsapp.authorizedSellerPhone}`,
      text: msg.text,
      media: msg.media,
      isFromMe: Boolean(msg.isFromMe),
      replyTarget:{channel:'whatsapp',recipient:String(whatsapp.dedicatedMode===false?whatsapp.connectedPhone:whatsapp.authorizedSellerPhone)}, 
      messageId:msg.id,
      messageIds:msg.messageIds,
    });
    if (result?.reply && !result.replyQueued && whatsapp.status === 'connected') {
      await whatsapp.sendMessage(msg.from, result.reply).catch(() => {});
    }
  });

  telegram.onMessage(async (msg) => {
    const result = await nlp.handleSellerMessage({
      senderKey: `tg:${msg.chatId}`,
      replyTarget:{channel:'telegram',recipient:String(msg.chatId)},
      text: msg.text,
      media: msg.media??[],
      messageId:msg.id,
      messageIds:msg.messageIds,
    });
    if (result?.reply && !result.replyQueued) {
      await telegram.sendMessage(msg.chatId, result.reply).catch(() => {});
    }
  });

  const server = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader(
      'content-security-policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'",
    );

    try {
      ensureLocal(req, config);
      const u = new URL(req.url, `http://${config.host}:${config.port}`);
      const route = u.pathname;
      if (handleBootRequest(req, res, u, bootSecret, config.port)) return;

      if (route.startsWith('/api/')) {
        const cookies = String(req.headers.cookie || '')
          .split(';')
          .map((x) => x.trim());
        const headerToken = req.headers['x-desapega-session'];
        if (!cookies.includes(`desapega_session=${sessionToken}`) && headerToken !== sessionToken) {
          throw new HttpError('Sessão local não autorizada', 401);
        }
      }

      // 1. Servir arquivos estáticos (frontend/dist prioritário, fallback para src/ui/)
      if (req.method === 'GET' && !route.startsWith('/api/')) {
        // Mantém /lab acessível mesmo quando frontend/dist existe
        if (route === '/lab' || route === '/lab.js') {
          const [file, contentType] = legacyAssets[route];
          if (route === '/lab') {
            res.setHeader('set-cookie', `desapega_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict`);
          }
          res.writeHead(200, { 'content-type': contentType });
          fs.createReadStream(path.join(uiRoot, file)).pipe(res);
          return;
        }

        const hasReactBuild = fs.existsSync(path.join(frontendDistRoot, 'index.html'));
        if (hasReactBuild) {
          const directFile = safeDistFile(frontendDistRoot, route);
          const targetFile = directFile || path.join(frontendDistRoot, 'index.html');
          const ext = path.extname(targetFile).toLowerCase();
          if (targetFile.endsWith('index.html')) {
            res.setHeader('set-cookie', `desapega_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict`);
          }
          res.writeHead(200, { 'content-type': MIME_TYPES[ext] || 'application/octet-stream' });
          fs.createReadStream(targetFile).pipe(res);
          return;
        }

        if (legacyAssets[route]) {
          if (route === '/') {
            res.setHeader('set-cookie', `desapega_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict`);
          }
          const [file, contentType] = legacyAssets[route];
          res.writeHead(200, { 'content-type': contentType });
          fs.createReadStream(path.join(uiRoot, file)).pipe(res);
          return;
        }
      }

      // 2. Mídia local
      if (req.method === 'GET' && route.startsWith('/api/media/')) {
        const id = route.slice('/api/media/'.length);
        const file = getImagePath(config.dataDir, id);
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, {
          'content-type': ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg',
          'cache-control': 'private, max-age=600',
        });
        fs.createReadStream(file).pipe(res);
        return;
      }

      // 3. Endpoints GET
      if (req.method === 'GET') {
        if (route === '/api/health') {
          return json(res, 200, {
            ok: true,
            version: '0.2.1',
            mode: isLiveMarketplaceEnabled() ? 'live-enabled' : 'draft-only',
            date: new Date().toISOString(),
          });
        }
        if (route === '/api/overview') {
          return json(res, 200, {
            products: store.listProducts(),
            jobs: store.listJobs(),
            listings: store.listListings(),
            skills: store.listSkills(),
            audit: store.listAudit(25),
            teachSessions: teach.active(),
            platforms,
            capabilities: CAPABILITIES,
            policy: SALES_POLICY,
            livePublishingEnabled: isLiveMarketplaceEnabled(),
            whatsapp: whatsapp.getStatus(),
            telegram: telegram.getStatus(),
            worker: worker.getStatus(),
            supervisor: supervisor.status(),
            ai: await aiRouter.getStatus({ skipProbes: true }),
            setup: {
              completed: store.getSetting('setup_completed') === true || store.getSetting('setup_completed') === 'true',
              rulesConfirmed: store.getSetting('setup_rules_confirmed') === true || store.getSetting('setup_rules_confirmed') === 'true',
            },
          });
        }
        if (route === '/api/products') return json(res, 200, store.listProducts());
        if(route==='/api/listings')return json(res,200,store.listListings().map(l=>({...l,availabilityRequest:store.getSetting('sales.availability.'+l.id,null),editRequest:store.getSetting('sales.edit.'+l.id,null),confirmedSold:store.getSetting('sales.confirmed-sold.'+l.productId,false)})));
        if (route === '/api/jobs') return json(res, 200, store.listJobs());
        if (route === '/api/skills') return json(res, 200, store.listSkills());
        if (route === '/api/integrations/mcp') return json(res, 200, localMcp.status());
        if (route === '/api/integrations/status') {
          const registry=aiRouter.registry;
          const model=registry?.getVerifiedModel?.();
          return json(res,200,{scope:'lab-only',controls:{externalObserversEnabled:config.externalObserversEnabled===true,localMcpEnabled:config.localMcpEnabled===true,flauiEnabled:config.flauiEnabled===true},observers:{...(engine.optionalObservers?.status?.()??{}),...(engine.agentBrowserObserver?{agentBrowser:engine.agentBrowserObserver.status()}: {})},mcp:localMcp.status(),flaui:{supported:engine.nativeFileDialog?.supported?.()===true,installed:process.platform==='win32'&&Boolean(verifiedFlaUiHelper(config.dataDir))},extension:{enabled:config.extensionObserverEnabled===true},model:{tag:model?.modelId===registry?.getActiveModelId?.()?model?.tag??null:null,visionBenchmarkRecorded:model?.modelId===registry?.getActiveModelId?.()&&model?.visionPassed===true}});
        }
        if (route === '/api/cooperative/status') {
          return json(res, 200, {
            capabilities: engine.capabilityRegistry?.snapshot?.() ?? null,
            observations: engine.observationStore?.status?.() ?? null,
            operationalMemory: engine.operationalMemory?.status?.() ?? null,
            recovery: engine.recoveryCoordinator?.snapshot?.() ?? [],
          });
        }
        if (route === '/api/teach/active') return json(res, 200, teach.active());

        // Diagnósticos e Provisionamento automático
        if (route === '/api/diagnostics') {
          if (!lastDiagnostics) {
            lastDiagnostics = await runDiagnostics({ config, store, skipNetwork: true });
          }
          return json(res, 200, lastDiagnostics);
        }
        if (route === '/api/provision/status') {
          return json(res, 200, provisioner.getStatus());
        }

        // Setup
        if(route==='/api/setup/readiness')return json(res,200,setupReadiness({store,config,provisioner,whatsapp,telegram,operationAuthorizationPolicy,aiStatus:await aiRouter.getStatus({skipProbes:true})}));
        if (route === '/api/setup/status') {
          const accounts = store.listAccounts();
          const wa = whatsapp.getStatus();
          return json(res, 200, {
            completed: store.getSetting('setup_completed') === true || store.getSetting('setup_completed') === 'true',
            rulesConfirmed: store.getSetting('setup_rules_confirmed') === true || store.getSetting('setup_rules_confirmed') === 'true',
            accountsConnected: accounts.filter((a) => a.status === 'connected').map((a) => a.platform),
            whatsappConnected: wa.connected,
            aiMode: (await aiRouter.getStatus({ skipProbes: true })).activeProvider,
          });
        }
        if (route === '/api/setup/rules') {
          const custom = store.getSetting('commercial_rules_json');
          return json(res, 200, {
            policy: SALES_POLICY,
            confirmed: store.getSetting('setup_rules_confirmed') === true || store.getSetting('setup_rules_confirmed') === 'true',
            custom: typeof custom === 'string' ? JSON.parse(custom) : (custom || {}),
          });
        }

        // Contas
        if (route === '/api/accounts') {
          return json(res, 200, store.listAccounts());
        }

        // Canais
        if (route === '/api/whatsapp/status') return json(res, 200, whatsapp.getStatus());
        if (route === '/api/telegram/status') return json(res, 200, telegram.getStatus());
        if(route==='/api/sales/config')return json(res,200,{autoReplyEnabled:getEffectivePolicy(store).autoReplyEnabled,primaryChannel:store.getSetting('sales.primary-channel','auto'),livePublishingEnabled:isLiveMarketplaceEnabled()});

        // Conversas e aprovações
        if (route === '/api/conversations') {
          return json(res, 200, store.listConversations({
            platform: u.searchParams.get('platform') || null,
            status: u.searchParams.get('status') || null,
          }));
        }
        const convMsgsMatch = route.match(/^\/api\/conversations\/([^/]+)\/messages$/);
        if (convMsgsMatch) {
          return json(res, 200, store.listMessages(convMsgsMatch[1]));
        }
        if (route === '/api/approvals') {
          return json(res, 200, store.listApprovals({ status: u.searchParams.get('status') || null }));
        }

        // IA e Backups
        if (route === '/api/ai/status') return json(res, 200, await aiRouter.getStatus());
        if (route === '/api/ai/provision/status') return json(res,200,await aiRouter.getModelProvisionStatus());
        if (route === '/api/ai/models') {
          const status = await aiRouter.getStatus({ skipProbes: true });
          if (typeof aiRouter.listModels === 'function') {
            const raw = await aiRouter.listModels();
            const models = Array.isArray(raw) ? raw : (raw?.models || []);
            return json(res, 200, {
              models,
              hardwareProfile: status.hardwareProfile || null,
              activeModelId: status.activeModelId || null,
              recommendedModelId: status.recommendedLocalModel?.id || null,
            });
          }
          const reg = await import('./ai/model-registry.js').catch(() => null);
          if (reg?.DEFAULT_MODEL_CATALOG) {
            return json(res, 200, {
              models: reg.DEFAULT_MODEL_CATALOG,
              hardwareProfile: status.hardwareProfile || null,
              activeModelId: status.activeModelId || null,
              recommendedModelId: status.recommendedLocalModel?.id || null,
            });
          }
          return json(res, 200, { models: [], hardwareProfile: status.hardwareProfile || null, activeModelId: null });
        }
        if (route === '/api/capabilities') {
          const persisted = typeof store.listCapabilities === 'function' ? store.listCapabilities() : [];
          return json(res, 200, {
            engine: CAPABILITIES,
            runtime: engine.getRuntimeStatus?.()??null,
            platforms: {
              olx: getAdapter('olx').capabilities(),
              facebook: getAdapter('facebook').capabilities(),
              lab: getAdapter('lab').capabilities(),
            },
            persisted,
            items:['olx','facebook'].flatMap(platform=>getAdapter(platform).detailedCapabilities?.().map(c=>({
              ...c,action:c.operation,
              permitted:c.permitted&&(config.livePublishingEnabled||['createLocalDraft','inspectCurrentPage','connectAccount','checkSession'].includes(c.operation)),
              blockedReason:c.blockedReason||(!config.livePublishingEnabled&&!['createLocalDraft','inspectCurrentPage','connectAccount','checkSession'].includes(c.operation)?'Modo comercial real desabilitado.':null)
            }))||[]),
          });
        }
        if (route === '/api/operations') {
          const ops = typeof store.listOperations === 'function'
            ? store.listOperations({ status: u.searchParams.get('status') || null })
            : [];
          return json(res, 200, ops);
        }
        if (route === '/api/backups') return json(res, 200, store.listBackups());
      }

      // 4. Endpoints POST
      if (req.method === 'POST') {
        const b = await bodyOf(req);

        // Existentes
        if (route === '/api/products') return json(res, 201, store.addProduct(b));
        if (route === '/api/uploads') {
          return json(
            res,
            201,
            uploadImage(config.dataDir, {
              name: b.name ?? b.filename ?? '',
              mime: b.mime ?? b.mimeType,
              base64: b.base64 ?? b.dataBase64,
            }),
          );
        }
        if (route === '/api/jobs/prepare') {
          const platformsRequested = Array.isArray(b.platforms) ? b.platforms : ['olx', 'facebook'];
          if (
            platformsRequested.length < 1 ||
            platformsRequested.length > 2 ||
            platformsRequested.some((p) => !['olx', 'facebook'].includes(p))
          ) {
            throw new Error('Plataformas inválidas');
          }
          return json(
            res,
            201,
            [...new Set(platformsRequested)].map((p) => store.addPrepareJob(b.productId, p)),
          );
        }
        if (route === '/api/jobs/run') {
          const result = await supervisor.run('manual-worker', () => worker.processAll(30,{onProgress:()=>supervisor.progress(),concurrency:workerConcurrency()}));
          if (!result.accepted) throw new HttpError('Fila já está em processamento.',409);
          return json(res,200,result.value);
        }
        if (route === '/api/integrations/config') {
          return json(res,200,updateLabControls({config,store,engine,localMcp},b));
        }
        if (route === '/api/integrations/lab-skill') return json(res,201,createSyntheticLabSkill(store,config.port));
        if (route === '/api/integrations/browserlearn/compile') {
          if(config.localMcpEnabled!==true) throw new Error('Integração BrowserLearn desativada.');
          const skill=store.getSkill(b.skillId);
          const result=await compileBrowserLearnSkill({dataDir:config.dataDir,skill,port:config.port});
          return json(res,200,result);
        }
        if (route === '/api/integrations/browserlearn/import') {
          if(config.localMcpEnabled!==true) throw new Error('Integração BrowserLearn desativada.');
          const steps=importBrowserLearnWorkflow(b.workflow,config.port);
          const skill=store.transaction(()=>{const run=store.createTeachRun('lab','publish');return store.finishTeachRun(run.id,steps);});
          return json(res,201,skill);
        }
        if (route === '/api/integrations/uivision/export') return json(res, 200, exportUiVisionLabMacro(store.getSkill(b.skillId),config.port));
        if (route === '/api/integrations/mcp/probe') return json(res, 200, await localMcp.probe(b.provider));
        if (route === '/api/teach/start') return json(res, 201, await teach.start(b.platform, b.operation));
        if (route === '/api/teach/stop') return json(res, 200, await teach.stop(b.runId));

        const reviewMatch = route.match(/^\/api\/skills\/([0-9a-f-]{36})\/review$/);
        if (reviewMatch) return json(res, 200, store.reviewSkill(reviewMatch[1]));

        if (route === '/api/lab/replay') {
          const skill = store.getSkill(b.skillId);
          if (!skill) throw new Error('Habilidade inexistente');
          const params = { ...b.params, photos: resolvePhotoPaths(config.dataDir, b.params?.photos) };
          return json(res, 200, await teach.replayLab(skill, params));
        }

        // Diagnósticos e Provisionamento automático
        if (route === '/api/diagnostics/run') {
          lastDiagnostics = await runDiagnostics({
            config,
            store,
            skipNetwork: Boolean(b.skipNetwork),
          });
          return json(res, 200, lastDiagnostics);
        }
        if (route === '/api/provision/run') {
          const status = await provisioner.runProvisioning({
            installBrowserIfMissing: b.installBrowserIfMissing !== false,
          });
          return json(res, 200, status);
        }
        if (route === '/api/provision/browser') {
          const component = await provisioner.provisionBrowser({maxRetries:Number.isInteger(b.maxRetries)?Math.max(1,Math.min(3,b.maxRetries)):2});
          return json(res, 200, { component, status: provisioner.getStatus() });
        }

        // Setup
        if (route === '/api/setup/complete') {
          store.setSetting('setup_completed', 'true');
          store.audit('setup.completed', {});
          return json(res, 200, { completed: true });
        }
        if (route === '/api/setup/rules') {
          store.setSetting('setup_rules_confirmed', 'true');
          if (b && Object.keys(b).length > 0) {
            store.setSetting('commercial_rules_json', JSON.stringify(b));
            store.setSetting('sales.rules', b);
          }
          store.audit('setup.rules_confirmed', {});
          return json(res, 200, { confirmed: true, policy: SALES_POLICY });
        }

        // Contas
        const accConnect = route.match(/^\/api\/accounts\/connect\/(olx|facebook|lab)$/);
        if (accConnect) {
          const platformId = accConnect[1];
          const adapter = getAdapter(platformId);
          const connectPromise = adapter.connectAccount(b);
          activeConnectPromises.set(platformId, connectPromise);
          let result;
          try {
            result = await connectPromise;
          } finally {
            if (activeConnectPromises.get(platformId) === connectPromise) {
              activeConnectPromises.delete(platformId);
            }
          }
          const isConnected = Boolean(result?.connected);
          const accountStatus = isConnected
            ? 'connected'
            : result?.blocked
              ? 'assisted_required'
              : result?.status || 'disconnected';
          const account = store.upsertAccount({
            platform: platformId,
            status: accountStatus,
            accountLabel: result?.accountLabel || b.accountLabel || '',
            session: result?.storageStatePath ? { storageStatePath: result.storageStatePath } : null,
            capabilities: result?.availableOperations || adapter.capabilities(),
            lastCheckedAt: new Date().toISOString(),
          });
          return json(res, 200, {
            account,
            result,
            connected: isConnected,
            status: accountStatus,
            message:
              result?.reason ||
              (isConnected
                ? `Conta ${platformId.toUpperCase()} conectada e verificada com sucesso.`
                : `Não foi possível concluir o login na ${platformId.toUpperCase()}.`),
          });
        }

        const accFinish = route.match(/^\/api\/accounts\/finish-login\/(olx|facebook|lab)$/);
        if (accFinish) {
          const platformId = accFinish[1];
          const adapter = getAdapter(platformId);
          const savedSession = store.getAccountSession(platformId);
          if (typeof adapter.signalFinishLogin === 'function') {
            adapter.signalFinishLogin();
          }
          const activePromise = activeConnectPromises.get(platformId);
          let result;
          if (activePromise) {
            result = await activePromise;
          } else if (typeof adapter.finishLogin === 'function') {
            result = await adapter.finishLogin({ ...b, storageStatePath: savedSession?.storageStatePath || null });
          } else {
            result = await adapter.checkSession({ storageStatePath: savedSession?.storageStatePath || null });
          }
          const isConnected = Boolean(result?.connected || result?.authenticated);
          const accountStatus = isConnected ? 'connected' : (result?.status || 'disconnected');
          const account = store.upsertAccount({
            platform: platformId,
            status: accountStatus,
            accountLabel: result?.accountLabel || b.accountLabel || '',
            session: result?.storageStatePath ? { storageStatePath: result.storageStatePath } : savedSession,
            capabilities: result?.availableOperations || adapter.capabilities(),
            lastCheckedAt: new Date().toISOString(),
          });
          return json(res, 200, {
            account,
            result,
            connected: isConnected,
            status: accountStatus,
            message:
              result?.reason ||
              (isConnected
                ? `Login na ${platformId.toUpperCase()} confirmado e verificado.`
                : `Login na ${platformId.toUpperCase()} ainda não foi concluído.`),
          });
        }

        const accCheck = route.match(/^\/api\/accounts\/check\/(olx|facebook|lab)$/);
        if (accCheck) {
          const platformId = accCheck[1];
          const adapter = getAdapter(platformId);
          const savedSession = store.getAccountSession(platformId);
          const result = await adapter.checkSession({
            storageStatePath: savedSession?.storageStatePath || null,
          });
          const isAuth = Boolean(result?.authenticated);
          const account = store.upsertAccount({
            platform: platformId,
            status: isAuth ? 'connected' : (result?.status || 'disconnected'),
            capabilities: result?.operations || adapter.capabilities(),
            lastCheckedAt: new Date().toISOString(),
          });
          return json(res, 200, {
            account,
            result,
            authenticated: isAuth,
            status: account.status,
            message:
              result?.reason ||
              (isAuth
                ? `Sessão ${platformId.toUpperCase()} ativa.`
                : `Sessão ${platformId.toUpperCase()} não autenticada.`),
          });
        }

        // WhatsApp
        if (route === '/api/whatsapp/connect') {
          const sellerPhone = b.authorizedSellerPhone ?? b.sellerPhone;
          if (sellerPhone !== undefined && sellerPhone !== null) whatsapp.setAuthorizedSellerPhone(String(sellerPhone));
          if (typeof b.dedicatedMode === 'boolean') whatsapp.setDedicatedMode(b.dedicatedMode);
          const status = await whatsapp.connect({ mode: b.mode || 'qr', phoneNumber: b.phoneNumber ?? b.phone ?? '' });
          return json(res, 200, status);
        }
        if (route === '/api/whatsapp/pair') {
          const sellerPhone = b.authorizedSellerPhone ?? b.sellerPhone;
          if (sellerPhone !== undefined && sellerPhone !== null) whatsapp.setAuthorizedSellerPhone(String(sellerPhone));
          if (typeof b.dedicatedMode === 'boolean') whatsapp.setDedicatedMode(b.dedicatedMode);
          const status = await whatsapp.connect({ mode: 'pairing', phoneNumber: b.phoneNumber ?? b.phone });
          return json(res, 200, status);
        }
        if (route === '/api/whatsapp/disconnect') {
          const status = await whatsapp.disconnect({ clearAuth: Boolean(b.clearAuth) });
          return json(res, 200, status);
        }
        if (route === '/api/whatsapp/test') {
          const sent = await whatsapp.sendTestMessage(b.phoneNumber ?? b.phone, b.text ?? b.message);
          return json(res, 200, sent);
        }

        if(route==='/api/sales/config'){
          if(typeof b.autoReplyEnabled!=='boolean'||!['auto','whatsapp','telegram'].includes(b.primaryChannel))throw new HttpError('Configuração comercial inválida.');
          store.transaction(()=>{const previous=store.getSetting('sales.rules',{});store.setSetting('sales.rules',{...previous,autoReplyEnabled:b.autoReplyEnabled});store.setSetting('sales.primary-channel',b.primaryChannel);store.audit('sales.config.updated',{autoReplyEnabled:b.autoReplyEnabled,primaryChannel:b.primaryChannel});});
          return json(res,200,{autoReplyEnabled:b.autoReplyEnabled,primaryChannel:b.primaryChannel,livePublishingEnabled:isLiveMarketplaceEnabled()});
        }
        // Telegram
        if (route === '/api/telegram/config') {
          const tgPayload = {
            ...b,
            allowedChatIds: b.allowedChatIds ?? (b.chatId ? [String(b.chatId)] : undefined),
            enabled: b.enabled ?? (b.botToken ? true : undefined),
          };
          const status = telegram.configure(tgPayload);
          if (status.enabled && b.start !== false && !status.running) {
            await telegram.start().catch(() => {});
          } else if (!status.enabled && status.running) {
            telegram.stop();
          }
          return json(res, 200, telegram.getStatus());
        }

        // Conversas e Aprovações
        const convReply = route.match(/^\/api\/conversations\/([^/]+)\/reply$/);
        if (convReply) {
          const conversationId = convReply[1];
          const conv = store.getConversation(conversationId);
          if (!conv) throw new HttpError('Conversa não encontrada', 404);
          const text=validateOutboundText(b.text??b.body);if(store.getSetting('sales.confirmed-sold.'+conv.productId,false))throw new HttpError('Venda já confirmada; atendimento encerrado.',409);
          const source=store.listMessages(conversationId,500).filter(m=>m.direction==='inbound').at(-1);
          if(conv.platform!=='lab'&&!source)throw new HttpError('Mensagem original não identificada',409);
          const externalId = `manual:${Date.now()}:${randomBytes(4).toString('hex')}`;
          const {added,job}=store.transaction(()=>{
          const added = store.addMessage({
            conversationId,
            externalId,
            direction: 'outbound',
            sender: 'Vendedor',
            body: text,
            status: 'queued',
          });
          const enqueue = typeof store.enqueueJob === 'function' ? store.enqueueJob.bind(store) : store.addJob.bind(store);
          const job = enqueue({
            productId: conv.productId || null,
            platform: conv.platform,
            kind: 'reply-buyer',
            idempotencyKey: `manual-reply:${conversationId}:${externalId}`,
            payload: { conversationId, body: text, messageId: added.message?.id || null,sourceMessageId:source?.externalId },
          });
          return {added,job};});
          return json(res, 201, { ...added.message, job });
        }

        const appResolve = route.match(/^\/api\/approvals\/([^/]+)\/resolve$/);
        if (appResolve) {
          const approvalId = appResolve[1];
          const status =
            b.status ??
            (b.decision === 'approved' || b.approved === true ? 'approved' : 'rejected');
          const outcome=decideOffer(store,approvalId,{status,note:b.decisionNote??b.note??null,channel:'ui'});
          if(outcome?.blocked)return json(res,409,{error:'A notificação da proposta ainda está sendo enviada. Aguarde a confirmação e tente novamente.',reason:outcome.reason});
          return json(res,200,{...outcome.approval,queuedJobs:outcome.queuedJobs,duplicate:outcome.duplicate===true});
        }

        // Anúncios (pause / sold)
        const listEdit=route.match(/^\/api\/listings\/([^/]+)\/edit$/);
        if(listEdit)return json(res,200,requestListingEdit(store,listEdit[1],b.patch??b));
        const listAvailability=route.match(/^\/api\/listings\/([^/]+)\/(pause|resume)$/);
        if(listAvailability){
          const listing=store.getListing(listAvailability[1]);if(!listing)throw new HttpError('Anúncio não encontrado',404);
          return json(res,200,requestAvailability(store,listing.id,listAvailability[2]==='pause'?'paused':'active'));
        }
        const listSold = route.match(/^\/api\/listings\/([^/]+)\/sold$/);
        if (listSold) {
          const listing = store.getListing(listSold[1]);
          if (!listing) throw new HttpError('Anúncio não encontrado', 404);
          const result = negotiation.markProductSold(listing.productId, { soldPlatform: listing.platform });
          if(result?.blocked){const error=result.reason==='seller_notification_in_progress'?'A notificação de proposta ainda está sendo enviada. Aguarde e tente confirmar a venda novamente.':'Há uma resposta a comprador em execução ou sem confirmação de entrega. Reconcilie a conversa antes de confirmar a venda.';return json(res,409,{error,reason:result.reason});}
          return json(res, 200, result);
        }

        // Worker pause/resume
        if (route === '/api/worker/pause') return json(res, 200, worker.pause(b.reason));
        if (route === '/api/worker/resume') return json(res, 200, worker.resume());

        // IA
        if (route === '/api/ai/config') {
          const aiPayload = {
            ...b,
            preferredMode: b.preferredMode ?? b.mode,
            apiKeys: b.apiKeys ?? (b.provider && b.apiKey ? { [b.provider]: b.apiKey } : undefined),
          };
          return json(res, 200, await aiRouter.configure(aiPayload));
        }
        if (route === '/api/ai/provision') {
          return json(res,200,await aiRouter.provisionModel({modelId:typeof b.modelId==='string'?b.modelId:undefined,requireVision:b.requireVision===true,allowDownload:b.allowDownload===true,allowRuntimeInstall:b.allowRuntimeInstall===true}));
        }
        if (route === '/api/ai/benchmark' || route === '/api/ai/eval') {
          if (typeof aiRouter.runBenchmark === 'function') {
            return json(res, 200, await aiRouter.runBenchmark(b));
          }
          const evalMod = await import('./ai/eval-engine.js').catch(() => null);
          const status = await aiRouter.getStatus({ skipProbes: true });
          if (evalMod?.EvalEngine) {
            const engine = new evalMod.EvalEngine();
            const bench = await engine.runBenchmark(
              async (item) => {
                if (item.expected?.priceCents !== undefined) {
                  const extracted = await aiRouter.extractJson(item.prompt,{title:'',priceCents:0});
                  return {data:extracted.data,text:JSON.stringify(extracted.data),provider:extracted.provider,model:extracted.model};
                }
                const output = await aiRouter.chat([{ role: 'user', content: item.prompt }]);
                return {text:typeof output==='string'?output:output?.text||'',provider:output?.provider,model:output?.model};
              },
              { modelId: b.modelId || status.activeProvider || 'deterministic' },
            );
            return json(res, 200, bench);
          }
          throw new HttpError('Motor de avaliação indisponível.',503);
        }

        // Backups
        if (route === '/api/backups/create') {
          const backup = createBackup({ store, dataDir: config.dataDir });
          return json(res, 201, backup);
        }
        if (route === '/api/backups/restore') {
          const result=await supervisor.run('backup-restore',()=>restoreBackup(b.filePath, {
            store,
            dataDir: config.dataDir,
            expectedSha256: b.sha256 || null,
          }));
          if(!result.accepted)throw new HttpError('Restauração bloqueada: fila em execução.',409);
          return json(res, 200, result.value);
        }

        // Teach Studio: rollback e teste de skill
        const skillRollback = route.match(/^\/api\/teach\/skills\/([^/]+)\/rollback$/);
        if (skillRollback) {
          const rolled =
            b.version !== undefined
              ? teach.rollbackSkill(skillRollback[1], Number(b.version))
              : store.rollbackSkill(skillRollback[1]);
          return json(res, 200, rolled);
        }
        const skillTest = route.match(/^\/api\/teach\/skills\/([^/]+)\/test$/);
        if (skillTest) {
          const skill = store.getSkill(skillTest[1]);
          if (!skill) throw new HttpError('Habilidade não encontrada', 404);
          const params = { ...b.params, photos: resolvePhotoPaths(config.dataDir, b.params?.photos) };
          if (skill.platform === 'lab') {
            return json(res, 200, await teach.replayLab(skill, params));
          }

          // Validação estrutural offline IR v2 para habilidades externas (sem simular sucesso de navegador real)
          const steps = Array.isArray(skill.steps) ? skill.steps : [];
          const errors = [];
          if (steps.length === 0) {
            errors.push('Habilidade não possui passos gravados.');
          }
          const validActions = new Set(['click', 'fill', 'select', 'navigate', 'goto', 'wait', 'upload', 'press', 'type']);
          const sensitiveRe = /(password|passwd|senha|pin|cvv|token|cookie|cpf|secret)/i;
          steps.forEach((step, idx) => {
            const num = idx + 1;
            const action = String(step?.action || step?.type || '').toLowerCase();
            if (!validActions.has(action)) {
              errors.push(`Passo ${num}: ação inválida ou ausente ("${action || 'vazia'}").`);
            }
            if (['click', 'fill', 'select', 'type'].includes(action)) {
              const hasLocator = Boolean(
                step?.selector ||
                step?.testId ||
                step?.label ||
                step?.role ||
                step?.placeholder ||
                step?.target ||
                (Array.isArray(step?.semanticLocators) && step.semanticLocators.length > 0),
              );
              if (!hasLocator) {
                errors.push(`Passo ${num}: seletor semântico ou CSS ausente para "${action}".`);
              }
            }
            const rawVal = String(step?.value ?? '');
            if (rawVal && !/^\{\{.*\}\}$/.test(rawVal) && sensitiveRe.test(String(step?.name || step?.label || ''))) {
              errors.push(`Passo ${num}: campo sensível não parametrizado.`);
            }
          });
          return json(res, 200, {
            ok: errors.length === 0,
            mode: 'offline_ir_validation',
            realBrowserTested: false,
            errors,
            stepCount: steps.length,
            skillId: skill.id,
          });
        }
      }

      // 5. Endpoints DELETE
      if (req.method === 'DELETE') {
        const accDelete = route.match(/^\/api\/accounts\/(olx|facebook|lab)$/);
        if (accDelete) {
          const deleted = store.deleteAccount(accDelete[1]);
          return json(res, 200, { deleted });
        }
      }

      throw new HttpError('Rota não encontrada', 404);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 400;
      console.error('[desapega]', e.message);
      if (!res.headersSent) json(res, status, { error: String(e.message) });
      else res.end();
    }
  });

  return {
    server,
    store,
    teach,
    worker,
    aiRouter,
    whatsapp,
    telegram,
    nlp,
    negotiation,
    config,
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, () => {
          server.removeListener('error', reject);
          config.port = server.address().port;
          heartbeat?.start();

          // Recupera tarefas interrompidas e inicia loop de execução em segundo plano
          try {
            worker.recoverOnStartup();
            notifications.recover();
          } catch {
            // ignora erro de recuperação inicial
          }

          if (!config.disableBackgroundWorker && !workerTimer) {
            const workerIntervalMs = Number(config.workerIntervalMs || 3000);
            workerTimer = setInterval(async () => {
              supervisor.status();
              try {
                await supervisor.run('background-worker', async () => {
                await notifications.flush({onProgress:()=>supervisor.progress()});
                supervisor.progress();
                if(!worker.isPaused()) {
                  worker.promotePendingPublications?.();
                  await worker.processAll(5,{onProgress:()=>supervisor.progress(),concurrency:workerConcurrency()});
                  if(Date.now()>=nextReconciliationAt){
                    nextReconciliationAt=Date.now()+60_000;
                    await worker.reconcileAwaitingVerification?.({limit:2,onProgress:()=>supervisor.progress()});
                  }
                }
                });
              } catch {
                // Supervisor registra a falha sem reexecutar mutações incertas.
              }
            }, workerIntervalMs);
            workerTimer.unref?.();

            const syncIntervalMs = Number(config.syncInboxIntervalMs || 45_000);
            syncTimer = setInterval(() => {
              if (worker.isPaused()) return;
              try {
                scheduleInboxPolls({store,config,worker,authorize:browserPolicy});
              } catch {
                // ignora falha transitória de agendamento
              }
            }, syncIntervalMs);
            syncTimer.unref?.();
          }

          if (!config.disableAutoRestore) aiRouter.restoreManagedRuntime?.().catch(()=>{});
          if(!config.disableAutoRestore&&telegram.getStatus().enabled)telegram.start().catch(()=>{});
          if (!config.disableAutoRestore && whatsapp.hasSavedSession()) {
            whatsapp.autoRestoreIfSaved().catch(() => {});
          }

          resolve();
        });
      });
    },
    async close() {
      if (workerTimer) {
        clearInterval(workerTimer);
        workerTimer = null;
      }
      if (syncTimer) {
        clearInterval(syncTimer);
        syncTimer = null;
      }
      await supervisor.close();
      heartbeat?.stop();
      await aiRouter.closeManagedRuntime?.();
      telegram.stop();
      await whatsapp.disconnect().catch(() => {});
      return new Promise((resolve) =>
        server.close(() => {
          store.close();
          resolve();
        }),
      );
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config=appConfig();
  const lease=acquireInstanceLock(config.dataDir);
  if(!lease.acquired){
    console.error('Já existe uma instância usando o diretório de dados. PID:',lease.pid??'indeterminado');
    process.exitCode=1;
  }else{
    try{
      const app=createApplication(config);
      let closing=false;
      const shutdown=async()=>{
        if(closing)return;closing=true;
        try{await app.close();}finally{lease.release();}
      };
      process.once('SIGINT',()=>void shutdown().catch(error=>{console.error(error.message);process.exitCode=1;}));
      process.once('SIGTERM',()=>void shutdown().catch(error=>{console.error(error.message);process.exitCode=1;}));
      await app.listen();
      console.log('Desapega Hybrid iniciado: http://'+app.config.host+':'+app.config.port);
      console.log('Modo seguro: rascunhos locais. Nenhuma publicação externa é executada sem autorização.');
    }catch(error){lease.release();throw error;}
  }
}
