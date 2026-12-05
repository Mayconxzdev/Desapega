import {setupReadiness, commercialOperations} from './setup-readiness.js';
import {browserSessionDigest} from './platforms/marketplace-permission-records.js';
import { localBinding, isLocalRequest, takeBootSecret, handleBootRequest } from './runtime/local-http.js';
import { RuntimeHeartbeat } from './runtime/heartbeat.js';
import { RuntimeSupervisor } from './runtime/supervisor.js';
import { AgentTeam } from './runtime/agent-team.js';
import {AutonomyLevel} from './autonomy/level.js';
import {runtimeReleaseId} from './autonomy/evidence.js';
import { scheduleInboxPolls,inboxJobCurrent,inboxPreferences,inboxScheduleStatus,INBOX_INTERVAL_MINUTES } from './runtime/inbox-scheduler.js';
import {parseInboxHint,inboxHintPlatform} from './runtime/inbox-hint.js';
import http from 'node:http';
import os from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appConfig, acquireInstanceLock } from './config.js';
import { safeJsonParse } from './utils.js';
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
import { SALES_POLICY, getEffectivePolicy, resolveOfferFloor } from './policy.js';
import { CAPABILITIES, HybridAutomationEngine } from './automation/router.js';
import { uploadImage, getImagePath, resolvePhotoPaths } from './uploads.js';
import {NotificationRuntime} from './sales/notification-runtime.js';
import * as security from './security.js';
import { runDiagnostics } from './diagnostics.js';
import { createBackup, restoreBackup, verifyBackupFile } from './backup.js';
import { createProvisioner } from './provisioner.js';
import { AiRouter } from './ai/router.js';
import { WhatsAppChannel } from './channels/whatsapp.js';
import { TelegramChannel } from './channels/telegram.js';
import {decideOffer,approvalReplyCurrent} from './sales/approval-runtime.js';
import {validateOutboundText} from './sales/buyer-reply.js';
import {computeCommercialMetrics} from './runtime/metrics.js';
import {guardBuyerReply,sellerAuthorizedQuote} from './sales/guard-text.js';
import {factReplyCurrent,previousFactReply} from './sales/fact-runtime.js';
import {requestAvailability,availabilityIntent,availabilityJobCurrent,isPublicationHeld} from './sales/inventory-runtime.js';
import {isRemoteDraftScopeCurrent,REMOTE_DRAFT_ACTIVATION} from './sales/remote-draft.js';
import { SaleSignalRuntime } from './sales/sale-signal.js';
import { scanUploadedPixReceipt } from './sales/proof-ocr.js';
import {requestListingEdit,editJobCurrent} from './sales/edit-requests.js';
import { SalesNlpProcessor } from './sales/nlp.js';
import { NegotiationEngine } from './sales/negotiation.js';
import { buyerHandoffPending } from './sales/buyer-handoff.js';
import { OwnListingsRuntime } from './sales/own-listings.js';
import { EventHub } from './core/event-hub.js';
import { ExtensionBridgeManager } from './integrations/extension-bridge.js';
import { inspectAllNativeMessagingRegistrations,registerNativeMessagingHost } from './integrations/native-messaging-registration.js';
import {companionSetupState,companionBrowserChoices,registerChosenCompanion,launchSelectedCompanionBrowser,COMPANION_BROWSER_SETTING} from './integrations/companion-setup.js';
import { MobileCompanionGateway } from './channels/mobile-companion.js';
import { EmailIntakeParser } from './channels/email-intake.js';
import { buildAssistedHandoff } from './automation/desktop-assist.js';
import { buildSupportReport, createSupportReport } from './support-report.js';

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

function isWithinDirectory(rootDir, targetPath) {
  const root = process.platform === 'win32' ? rootDir.toLowerCase() : rootDir;
  const target = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
  return target.startsWith(root + path.sep);
}

/**
 * Resolve e confina o caminho de restauração ao diretório de backups sem permitir symlinks.
 */
function resolveSafeBackupRestorePath(backupsDir, rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new HttpError('Caminho do arquivo de backup obrigatório.', 400);
  }
  const root = path.resolve(backupsDir);
  const candidate = path.resolve(root, rawPath.trim());
  if (!isWithinDirectory(root, candidate)) {
    throw new HttpError('Caminho de backup inválido: fora do diretório permitido.', 400);
  }
  if (!fs.existsSync(root) || fs.lstatSync(root).isSymbolicLink()) {
    throw new HttpError('Diretório de backups inválido ou indisponível.', 400);
  }

  const relParts = path.relative(root, candidate).split(path.sep).filter(Boolean);
  let cursor = root;
  for (const part of relParts) {
    cursor = path.join(cursor, part);
    let stat;
    try {
      stat = fs.lstatSync(cursor);
    } catch {
      throw new HttpError('Arquivo de backup não encontrado.', 400);
    }
    if (stat.isSymbolicLink()) {
      throw new HttpError('Arquivo de backup não pode apontar para link simbólico.', 400);
    }
  }

  const finalStat = fs.lstatSync(candidate);
  if (!finalStat.isFile()) {
    throw new HttpError('Caminho de backup inválido.', 400);
  }
  const realRoot = fs.realpathSync(root);
  const realCandidate = fs.realpathSync(candidate);
  if (!isWithinDirectory(realRoot, realCandidate)) {
    throw new HttpError('Caminho de backup inválido: fora do diretório permitido.', 400);
  }
  return candidate;
}

/**
 * Valida entrada HTTP para criação de produto antes da persistência.
 */
function normalizeProductPayload(body) {
  const rawTitle = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!rawTitle) {
    throw new HttpError('Título do produto é obrigatório.', 400);
  }
  if (rawTitle.length > 160) {
    throw new HttpError('Título do produto deve ter no máximo 160 caracteres.', 400);
  }
  const hasCents = body?.priceCents !== undefined && body?.priceCents !== null && body?.priceCents !== '';
  const priceCents = hasCents ? Number(body.priceCents) : Math.round(Number(body?.price) * 100);
  if (!Number.isSafeInteger(priceCents) || priceCents <= 0) {
    throw new HttpError('Preço do produto inválido: informe um valor maior que zero.', 400);
  }
  return {
    ...body,
    title: rawTitle,
    ...(body?.price === undefined ? { price: priceCents / 100 } : {}),
  };
}

/**
 * Validação offline de passos gravados compatível com IR v2 e formato legado.
 */
function validateOfflineSkillSteps(steps) {
  const errors = [];
  const warnings = [];
  if (steps.length === 0) {
    errors.push('Habilidade não possui passos gravados.');
  }
  const validActions = new Set(['click', 'fill', 'select', 'navigate', 'goto', 'wait', 'upload', 'press', 'type']);
  const sensitiveRe = /(password|passwd|senha|pin|cvv|token|cookie|cpf|secret)/i;

  steps.forEach((step, idx) => {
    const num = idx + 1;
    const action = String(step?.kind || step?.action || step?.type || '').toLowerCase();
    if (!validActions.has(action)) {
      errors.push(`Passo ${num}: ação inválida ou ausente ("${action || 'vazia'}").`);
    }

    const hasObjectValues = (obj) =>
      Boolean(obj && typeof obj === 'object' && !Array.isArray(obj) && Object.values(obj).some((v) => (typeof v === 'string' ? v.trim().length > 0 : Boolean(v))));
    const hasSelector = typeof step?.selector === 'string' ? step.selector.trim().length > 0 : hasObjectValues(step?.selector);
    const hasSemantic = Array.isArray(step?.semanticLocators)
      ? step.semanticLocators.length > 0
      : hasObjectValues(step?.semanticLocators);

    if (['click', 'fill', 'select', 'type', 'upload'].includes(action)) {
      const hasLocator = Boolean(
        hasSelector ||
        hasSemantic ||
        step?.chooserSelector ||
        step?.testId ||
        step?.label ||
        step?.role ||
        step?.placeholder ||
        step?.target,
      );
      if (!hasLocator) {
        errors.push(`Passo ${num}: seletor semântico ou CSS ausente para "${action}".`);
      } else if (
        step?.selector &&
        typeof step.selector === 'object' &&
        step.selector.css &&
        !step.selector.label &&
        !step.selector.role &&
        !step.selector.testId
      ) {
        warnings.push(`Passo ${num}: depende apenas de seletor CSS sem âncora semântica.`);
      }
    }

    const rawVal = String(step?.value ?? '');
    const fieldHint = [
      step?.name,
      step?.label,
      step?.input,
      step?.selector?.label,
      step?.selector?.name,
      step?.semanticLocators?.label,
      step?.semanticLocators?.name,
    ]
      .filter(Boolean)
      .join(' ');
    if (rawVal && !/^\{\{.*\}\}$/.test(rawVal) && sensitiveRe.test(fieldHint)) {
      errors.push(`Passo ${num}: campo sensível não parametrizado.`);
    }
  });

  return { errors, warnings };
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
  const agents = new AgentTeam({store});
  const autonomy=new AutonomyLevel({store,releaseId:runtimeReleaseId()});
  const localAuthFile = path.join(config.dataDir, 'marketplace-authorizations.json');
  if (
    !config.marketplaceAuthorizationFile &&
    store.getSetting('sales.live-mode-enabled', false) === true &&
    fs.existsSync(localAuthFile)
  ) {
    config.marketplaceAuthorizationFile = localAuthFile;
    config.livePublishingEnabled = true;
  }
  const browserPolicy=createMarketplaceAutomationPolicy({config,store});
  const olxTransport=deps.olxTransport??new OlxWorkerTransport({store,config});
  // OAuth is a distinct, scoped transport; browser policy remains unchanged.
  const operationAuthorizationPolicy=(platform,operation)=>{const browser=browserPolicy(platform,operation);return browser.allowed?browser:platform==='olx'&&olxTransport.supports(operation)?{allowed:true,mode:'official-api'}:browser;};
  loadLabControls(config,store);
  const aiRouter = deps.aiRouter ?? new AiRouter({ store, dataDir: config.dataDir });
  const engine = deps.engine ?? new HybridAutomationEngine({ config, aiRouter, store });
  const eventHub = deps.eventHub ?? new EventHub({ store });
  if (engine.transportFailover) {
    engine.transportFailover.eventHub = eventHub;
  }
  let persistedExtToken = store.getSetting('extension.bridge_token', null);
  if (!persistedExtToken) {
    persistedExtToken = randomBytes(24).toString('hex');
    store.setSetting('extension.bridge_token', persistedExtToken);
  }
  const extensionBridge =
    deps.extensionBridge ??
    new ExtensionBridgeManager({
      dataDir: config.dataDir,
      eventHub,
      capabilityRegistry: engine.capabilityRegistry ?? null,
      bridgeToken: persistedExtToken,
    });
  const teach = deps.teach ?? new TeachService(store, config, { engine });
  const localMcp = new LocalMcpIntegrations({dataDir:config.dataDir,enabled:config.localMcpEnabled===true});
  const whatsapp =
    deps.whatsapp ??
    new WhatsAppChannel({ store, security, dataDir: config.dataDir });
  const telegram =
    deps.telegram ??
    new TelegramChannel({ store, security, dataDir: config.dataDir });
  const notifications=new NotificationRuntime({store,whatsapp,telegram});
  const saleSignals=new SaleSignalRuntime({store,notifications,level:()=>autonomy.status({ready:autonomyReady()}).expandedAutonomy?'A4':'A0'});
  const negotiation = deps.negotiation ?? new NegotiationEngine({ store, whatsapp, aiRouter, notifications, agents, saleSignals });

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

  const ownListings = deps.ownListings ?? new OwnListingsRuntime({store, config, getAdapter, notifications, authorize:browserPolicy});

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
  const runOperation = async (job, operation, input = {}, additionalExecutors = {}) => {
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
    const executeBrowser = () => adapter.runAuthenticatedOperation(operation, {
      ...input,
      storageStatePath:saved?.storageStatePath || null,
      authorization:{approved:authorized,validatedAdapter:authorized,complianceApproved:authorized,
        livePublishingEnabled:authorized,homologatedOperations},
    });
    // Keep one external-effect path. The Companion is currently qualified only
    // as an inbox observer here; form preparation is not a publication.
    if (job.platform === 'lab' || !engine.transportFailover) return executeBrowser();
    const executors = {'playwright-browser':executeBrowser,...additionalExecutors};
    if(operation==='readInbox' && extensionBridge.activeClients().length>0){
      executors['webextension-companion']=async()=>{
        if(!browserPolicy(job.platform,operation).allowed || !inboxJobCurrent(store,config,job))
          return {status:'assisted_required',blocked:true,reasonCode:'permission_denied'};
        const result=await extensionBridge.executeTransportOperation(operation,{platform:job.platform});
        return result?.identityVerified===true ? result : {verified:false,errorClass:'dependency_unhealthy'};
      };
    }
    const validateResult = result => {
      if(operation==='readInbox')return result?.verified===true && Array.isArray(result.threads);
      if(operation==='publish')return result?.status==='published' && result?.evidence?.verified===true && Boolean(result.listingUrl||result.externalUrl);
      const expected={sendMessage:'sent',editListing:'listing_edited',updateAvailability:'availability_updated'}[operation];
      return result?.status===expected && result?.verified===true;
    };
    const record=await engine.transportFailover.executeWithFailover({
      platform:job.platform,operation,executors,onlyProvided:true,strictPreCommit:true,validateResult,
      commitStarted:()=>Boolean(store.getJobCommit(job)),
    });
    if(record.ok)return record.result;
    if(record.requiresReconciliation)return {...record.result,status:'awaiting_verification',verified:false,reason:record.transportAccepted?record.result?.reason:'Efeito externo incerto; reconciliar antes de repetir.'};
    if(record.externalRestriction)return {...record.result,status:'assisted_required',blocked:true,reasonCode:record.errorClass,reason:record.result?.reason||'Verificação ou restrição da plataforma; ação preservada.'};
    if(record.result)return {...record.result,status:'assisted_required',verified:false,reasonCode:record.errorClass||'transport_result_unverified',reason:record.result.reason||'Resultado externo nao confirmado.'};
    if(record.error)throw record.error;
    return {status:'assisted_required',reason:'Nenhum transporte qualificado disponível.'};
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
        if(commit.details?.sessionDigest&&(store.getAccount(job.platform)?.id!==commit.details.accountId||
          browserSessionDigest(config.dataDir,job.platform)!==commit.details.sessionDigest))return {verified:false,reason:'A conta de origem da publicação mudou.'};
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
        if(operation==='updateAvailability'&&availabilityIntent(store, listing.id)?.reason===REMOTE_DRAFT_ACTIVATION){
          if(!isRemoteDraftScopeCurrent(store,config,listing))return {verified:false,reason:'A conta de origem do rascunho mudou.'};
          Object.assign(opts,{expectedTitle:listing.data.title,expectedPriceCents:listing.data.priceCents});
        }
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
      const accountId=store.getAccount(job.platform)?.id;
      const sessionDigest=browserSessionDigest(config.dataDir,job.platform);
      const beforeCommit=async()=>{
        if(isPublicationHeld(store,product.id)||store.getSetting('sales.confirmed-sold.'+product.id,false)||store.getListing(draft.id)?.status==='paused')throw Error('Venda ou pausa confirmada antes da publicação.');
        if(accountId!==store.getAccount(job.platform)?.id||sessionDigest!==browserSessionDigest(config.dataDir,job.platform))throw Error('A conta mudou antes da publicação.');
        store.beginJobCommit(job,{listingId:draft.id,title:draft.data.title,priceCents:draft.data.priceCents,accountId,sessionDigest});
      };
      const apiEligible=()=>job.platform==='olx'&&config.livePublishingEnabled&&
        ['publish','uploadPhotos'].every(op=>store.getSetting('homologation.platforms',{})?.olx?.homologatedOperations?.includes(op))&&olxTransport.canPublish(product,draft);
      const executeApi=async()=>{
        store.assertJobLease(job);
        if(!apiEligible())return {status:'assisted_required',reason:'API OLX sem escopo ou metadados autorizados.',reasonCode:'permission_denied'};
        return (await olxTransport.publish(job,{product,draft,beforeCommit}))??{ok:false,errorClass:'transport_unavailable'};
      };
      const apiReady=apiEligible();
      if(job.platform==='olx')engine.capabilityRegistry?.updateHealth('olx-official-api',{health:apiReady?'degraded':'unavailable',qualificationScope:apiReady?'fixture':'disabled'});
      if(browserPolicy(job.platform,'publish').allowed){
        // Only explicit independent OAuth authorization, and only technical precommit failover.
        // Security challenges, account identity failures and uncertain commits stop the chain.
        return runOperation(job,'publish',{product,draft:{...draft.data,photos:resolvePhotoPaths(config.dataDir,product.photos)},skill,beforeCommit},
          apiReady?{'olx-official-api':executeApi}:{});
      }
      if(apiReady)return executeApi();
      return {status:'assisted_required',reason:'Nenhum transporte de publicação configurado para este aparelho.',handoff:buildAssistedHandoff(product,draft,job.platform)};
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
      let localFailures = 0;
      for (const msg of threads) {
        store.assertJobLease(job);
        if(!inboxJobCurrent(store,config,job)||job.platform!=='lab'&&!browserPolicy(job.platform,'readInbox').allowed)return {status:'assisted_required',reason:'Escopo da leitura mudou durante o processamento.'};
        if (!msg.productId || !msg.conversationExternalId || !msg.messageExternalId || !msg.text) continue;
        try {
          const outcome = await negotiation.processIncomingBuyerMessage({
          platform:job.platform,conversationExternalId:msg.conversationExternalId,
          messageExternalId:msg.messageExternalId,productId:msg.productId,listingId:msg.listingId || null,
          buyerName:msg.buyerName || 'Comprador',buyerHandle:msg.buyerHandle || '',text:msg.text,
          enqueueReply:job.platform==='lab'||getEffectivePolicy(store).autoReplyEnabled,
          });
          if(!outcome.duplicated)synced++;
        } catch {
          // A stale or inconsistent thread must not discard other verified reads.
          localFailures++;
        }
      }
      if(localFailures)store.audit('inbox.thread_processing_failed',{platform:job.platform,count:localFailures});
      return job.platform==='lab'?{synced}:{synced,verified:true,verifiedThreads:result.verifiedThreads,unverifiedThreads:(result.unverifiedThreads??0)+localFailures};
    },
    async replyBuyer(job) {
      if(job.productId&&store.getSetting('sales.confirmed-sold.'+job.productId,false))return {status:'assisted_required',reason:'Venda já confirmada; resposta anterior não deve ser enviada.'};
      const conv = job.payload?.conversationId ? store.getConversation(job.payload.conversationId) : null;
      if(buyerHandoffPending(store,conv?.id))return {status:'assisted_required',reason:'O vendedor assumiu esta conversa.'};
      const listing=conv?.listingId?store.getListing(conv.listingId):null;
      if(job.platform!=='lab' && (!conv||conv.platform!==job.platform||!listing||listing.platform!==job.platform||listing.productId!==conv.productId||listing.status!=='published')) return {status:'assisted_required',reason:'Vínculo anúncio/conversa não confirmado.'};
      if(job.payload?.automatic&&job.platform!=='lab'&&!getEffectivePolicy(store).autoReplyEnabled)return {status:'assisted_required',reason:'Atendimento automático desativado pelo vendedor.'};
      const sourceMessageId=job.payload?.sourceMessageId;
      const quoteCurrent=()=>{
        const counter=job.payload?.sellerCounterCents;
        const quote=job.payload?.negotiationQuoteCents??counter;
        if(quote===undefined)return true;
        const product=store.getProduct(job.productId),current=conv?.listingId?store.getListing(conv.listingId):null;
        const price=current?.data?.priceCents??product?.priceCents;
        if(!conv||!product||!Number.isSafeInteger(price)||!Number.isSafeInteger(quote)||quote<=0||quote>price||quote>product.priceCents)return false;
        const discount=counter===undefined?getEffectivePolicy(store).defaultDiscountPercent:null;
        const floor=resolveOfferFloor(price,product.minPriceCents,discount);
        const authorized=floor===null?counter!==undefined:quote>=floor;
        if(!authorized)return false;
        if(quote===product.minPriceCents&&quote!==price)return false;
        return store.listMessages(conv.id,500).filter(m=>m.direction==='inbound').at(-1)?.externalId===sourceMessageId;
      };
      if(!factReplyCurrent(store,job))return {status:'assisted_required',reason:'Informação do vendedor substituída.'};
      if(!quoteCurrent())return {status:'assisted_required',reason:'Proposta de preço substituída ou fora da faixa vigente.'};
      if(!approvalReplyCurrent(store,job))return {status:'assisted_required',reason:'Decisão do vendedor substituída ou não confirmada.'};
      const sourceCurrent=()=>!sourceMessageId||!conv||store.listMessages(conv.id,500).filter(m=>m.direction==='inbound').at(-1)?.externalId===sourceMessageId;
      const guardCurrent=()=>guardBuyerReply({text:job.payload?.body??job.payload?.text,product:store.getProduct(job.productId),listing:conv?.listingId?store.getListing(conv.listingId):null,quoteCents:job.payload?.negotiationQuoteCents??job.payload?.sellerCounterCents??null,maxDiscountPct:getEffectivePolicy(store).maxDiscountPct??null});
      if(!sourceCurrent())return {status:'assisted_required',reason:'Conversa mudou depois que esta resposta foi preparada.'};
      try{guardCurrent();}catch(e){return {status:'assisted_required',reason:e.message};}
      if(job.platform!=='lab' && !store.listMessages(conv.id,500).some(m=>m.externalId===sourceMessageId&&m.direction==='inbound')) return {status:'assisted_required',reason:'Mensagem original não identificada.'};
      const previousReply=previousFactReply(store,job);
      if(job.payload?.priorReplyJobId&&!previousReply)return {status:'assisted_required',reason:'Envio anterior não confirmado.'};
      const replyBeforeCommit = async()=>{if(buyerHandoffPending(store,conv?.id))throw Error('O vendedor assumiu esta conversa.');if(!sourceCurrent())throw Error('Outra mensagem chegou antes do envio.');guardCurrent();if(!factReplyCurrent(store,job))throw Error('Informação do vendedor substituída antes do envio.');if(!quoteCurrent()||!approvalReplyCurrent(store,job))throw Error('Proposta substituída antes do envio.');if(store.getSetting('sales.confirmed-sold.'+job.productId,false))throw Error('Venda confirmada antes do envio.');store.beginJobCommit(job,{conversationId:conv?.id});};
      const replyText = job.payload?.body ?? job.payload?.text ?? '';
      return runOperation(job,'sendMessage',{threadId:conv?.externalId || job.payload?.conversationExternalId,previousReply,
        listingUrl:listing?.externalUrl,sourceMessageId,text:replyText,beforeCommit:replyBeforeCommit});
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
      const requireExistingDraft=availabilityIntent(store,listing.id)?.reason===REMOTE_DRAFT_ACTIVATION;
      const draftCurrent=()=>!requireExistingDraft||(isRemoteDraftScopeCurrent(store,config,store.getListing(listing.id))&&
        !isPublicationHeld(store,job.productId)&&['publish','uploadPhotos'].every(op=>browserPolicy(job.platform,op).allowed));
      if(!draftCurrent())return {status:'assisted_required',reason:'Não foi possível confirmar a conta e as permissões do rascunho.'};
      return runOperation(job,'updateAvailability',{listingId:job.payload?.listingId,listingUrl:listing?.externalUrl,availability:job.payload?.availability,expectedTitle:listing?.data?.title,expectedPriceCents:listing?.data?.priceCents,
        requireExistingDraft,beforeCommit:async()=>{if(!availabilityJobCurrent(store,job)||!draftCurrent())throw Error('A solicitação ou a conta do rascunho mudou.');store.beginJobCommit(job,{listingId:listing?.id});}});
    },
  };

  const worker = deps.worker ?? new WorkerQueue({ store, config, handlers: workerHandlers, whatsapp,notifications,operationAuthorizationPolicy,agents });
  const workerConcurrency=()=>engine.hardwareProfile?.maxConcurrentBrowsers>=2&&os.freemem()>=2500*1024**2?2:1;
  const nlp = deps.nlp ?? new SalesNlpProcessor({ store, aiRouter, worker, notifications,agents,saleSignals,ownListings });
  const listingsForUi=()=>store.listListings().map(listing=>({
    ...listing,
    availabilityRequest:availabilityIntent(store,listing.id),
    editRequest:store.getSetting('sales.edit.'+listing.id,null),
    confirmedSold:store.getSetting('sales.confirmed-sold.'+listing.productId,false),
  }));
  const scheduleInbox=(platform,trigger)=>agents.runSync('inbox.schedule',()=>scheduleInboxPolls({store,config,worker,authorize:browserPolicy,onlyPlatform:platform,trigger}),{platform});
  const mobileCompanion = deps.mobileCompanion ?? new MobileCompanionGateway({ store, eventHub, nlp, negotiation, notifications, scheduleInbox });
  const emailIntake = deps.emailIntake ?? new EmailIntakeParser({ store, eventHub, scheduleInbox });
  if (engine.transportFailover) {
    engine.transportFailover.registerExecutor('webextension-companion', ({ platform, operation, context }) =>
      extensionBridge.executeTransportOperation(operation, { platform, context }),
    );
    engine.transportFailover.registerExecutor('olx-official-api', async ({ platform, operation, context }) => {
      if (platform !== 'olx') throw Object.assign(new Error('API OLX restrita à plataforma OLX.'), { errorClass: 'dependency_unhealthy' });
      if (operation === 'publish') {
        const res = await olxTransport.publish(context.job, context);
        if (res === null) throw Object.assign(new Error('API OLX indisponível ou sem credencial.'), { errorClass: 'dependency_unhealthy' });
        return res;
      }
      throw Object.assign(new Error(`Operação não suportada pela API OLX: ${operation}`), { errorClass: 'dependency_unhealthy' });
    });
  }
  const provisioner = deps.provisioner ?? createProvisioner({ store, config });
  const autonomyReady=()=>setupReadiness({store,config,provisioner,whatsapp,telegram,operationAuthorizationPolicy}).commercialReady;

  let lastDiagnostics = null;
  let workerTimer = null;
  let syncTimer = null;
  const supervisor = new RuntimeSupervisor({ audit: (event, details) => store.audit(event, details) });
  // Only a packaged sidecar is monitored by the Tauri owner.
  const heartbeat = process.env.DESAPEGA_PACKAGED==='1' ? new RuntimeHeartbeat({dataDir:config.dataDir,shouldPulse:()=>!supervisor.status().recoveryRequired,onError:reason=>store.audit('runtime.heartbeat_failed',{reason})}) : null;
  let nextReconciliationAt=0;
  let nextAgentAuditAt=0;
  const scheduleAgentInbox=(options)=>agents.runSync('inbox.schedule',()=>scheduleInboxPolls(options));

  // Conecta mensagens recebidas do vendedor no WhatsApp e Telegram ao processador NLP
  whatsapp.onMessage(async (msg) => {
    if (!msg.isAuthorizedSeller) return;
    if (msg.voiceUnsupported && !msg.text && !msg.media?.length) {
      await whatsapp.sendMessage(msg.from, 'Envie os dados do celular por texto. Você também pode anexar fotos.').catch(() => {});
      return;
    }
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
    if (msg.voiceUnsupported && !msg.text && !msg.media?.length) {
      await telegram.sendMessage(msg.chatId, 'Envie os dados do celular por texto. Você também pode anexar fotos.').catch(() => {});
      return;
    }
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
      const u = new URL(req.url, `http://${config.host}:${config.port}`);
      const route = u.pathname;
      const reqOrigin = String(req.headers.origin || '');
      const isExtensionOrigin = /^(?:chrome-extension|moz-extension):\/\/[a-z0-9-]+$/i.test(reqOrigin);
      const isExtensionBridgeRoute = route === '/api/extension/heartbeat' || route === '/api/extension/event';
      const remote = req.socket?.remoteAddress;
      const validLoopbackHost = [`127.0.0.1:${config.port}`, `localhost:${config.port}`].includes(req.headers.host);
      const isLocalExtensionBridge =
        isExtensionBridgeRoute &&
        isExtensionOrigin &&
        ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) &&
        validLoopbackHost;

      if (!isLocalExtensionBridge) {
        ensureLocal(req, config);
      }
      if (handleBootRequest(req, res, u, bootSecret, config.port)) return;

      if (isExtensionBridgeRoute && isExtensionOrigin) {
        res.setHeader('access-control-allow-origin', reqOrigin);
        res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
        res.setHeader('access-control-allow-headers', 'content-type, x-desapega-extension-token');
        res.setHeader('vary', 'origin');
      }
      if (req.method === 'OPTIONS' && isExtensionBridgeRoute) {
        if (!isExtensionOrigin) {
          throw new HttpError('Origem não autorizada para ponte da extensão.', 403);
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (route.startsWith('/api/')) {
        const cookies = String(req.headers.cookie || '')
          .split(';')
          .map((x) => x.trim());
        const headerToken = req.headers['x-desapega-extension-token'];
        const sessionHeader = req.headers['x-desapega-session'];
        const hasWebSession = cookies.includes(`desapega_session=${sessionToken}`) || sessionHeader === sessionToken;
        const allowedExtensionCall =
          isExtensionBridgeRoute &&
          (isExtensionOrigin || !reqOrigin) &&
          (!headerToken || extensionBridge.validateToken(headerToken));
        if (!hasWebSession && !allowedExtensionCall) {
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
        const supportReportMatch = route.match(/^\/api\/diagnostics\/reports\/([0-9a-f-]{36})$/i);
        if (supportReportMatch) {
          const reportId = supportReportMatch[1].toLowerCase();
          const reportPath = path.join(config.dataDir, 'support-reports', 'desapega-support-' + reportId + '.zip');
          if (!fs.existsSync(reportPath) || !fs.statSync(reportPath).isFile()) throw new HttpError('Relatório não encontrado.', 404);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="desapega-diagnostico-' + reportId + '.zip"',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          fs.createReadStream(reportPath).pipe(res);
          return;
        }
        if (route === '/api/overview') {
          return json(res, 200, {
            products: store.listProducts(),
            jobs: store.listJobs(),
            listings: listingsForUi(),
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
            inboxSchedule: inboxScheduleStatus({store,config,worker,authorize:browserPolicy}),
            supervisor: supervisor.status(),
            ai: await aiRouter.getStatus({ skipProbes: true }),
            setup: {
              completed: store.getSetting('setup_completed') === true || store.getSetting('setup_completed') === 'true',
              rulesConfirmed: store.getSetting('setup_rules_confirmed') === true || store.getSetting('setup_rules_confirmed') === 'true',
            },
          });
        }
        if (route === '/api/products') return json(res, 200, store.listProducts());
        if(route==='/api/listings')return json(res,200,listingsForUi());
        if (route === '/api/jobs') return json(res, 200, store.listJobs());
        if (route === '/api/skills') return json(res, 200, store.listSkills());
        if (route === '/api/integrations/mcp') return json(res, 200, localMcp.status());
        if (route === '/api/integrations/status') {
          const registry=aiRouter.registry;
          const model=registry?.getVerifiedModel?.();
          return json(res,200,{scope:'lab-only',controls:{externalObserversEnabled:config.externalObserversEnabled===true,localMcpEnabled:config.localMcpEnabled===true,flauiEnabled:config.flauiEnabled===true},observers:{...(engine.optionalObservers?.status?.()??{}),...(engine.agentBrowserObserver?{agentBrowser:engine.agentBrowserObserver.status()}: {})},mcp:localMcp.status(),flaui:{supported:engine.nativeFileDialog?.supported?.()===true,installed:process.platform==='win32'&&Boolean(verifiedFlaUiHelper(config.dataDir))},extension:{enabled:config.extensionObserverEnabled===true},model:{tag:model?.modelId===registry?.getActiveModelId?.()?model?.tag??null:null,visionBenchmarkRecorded:model?.modelId===registry?.getActiveModelId?.()&&model?.visionPassed===true}});
        }
        if(route==='/api/autonomy/status')return json(res,200,autonomy.status({ready:autonomyReady()}));
        if (route === '/api/agents/status') return json(res,200,agents.status());
        if (route === '/api/cooperative/status') {
          const baseStatus =
            typeof engine.getCooperativeStatus === 'function'
              ? engine.getCooperativeStatus()
              : {
                  hardwareProfile: engine.hardwareProfile ?? null,
                  capabilities: engine.capabilityRegistry?.snapshot?.() ?? null,
                  rankedByTask: null,
                  observations: engine.observationStore?.status?.() ?? null,
                  operationalMemory: engine.operationalMemory?.status?.() ?? null,
                  learning: engine.learningEngine?.status?.() ?? null,
                  recovery: engine.recoveryCoordinator?.snapshot?.() ?? [],
                  plannerSupportedObjectives: engine.taskPlanner?.supportedObjectives ?? null,
                };
          const outboxAll = typeof store.listOutbox === 'function' ? store.listOutbox() : [];
          const outboxPending = outboxAll.filter((item) => item.status === 'pending').length;
          const outboxFailed = outboxAll.filter((item) => item.status === 'failed').length;
          const rawAudit = typeof store.listAudit === 'function' ? store.listAudit(30) : [];
          const recentEvents = rawAudit
            .filter((ev) => {
              const action = String(ev?.action || '');
              return action.startsWith('event.') || action.startsWith('cooperative.');
            })
            .slice(0, 15);
          return json(
            res,
            200,
            security.redactSecrets({
              ...baseStatus,
              commercialMetrics:computeCommercialMetrics(store),
              agentTeam:agents.status(),
              autonomy:autonomy.status({ready:autonomyReady()}),
              eventHub: eventHub.status(),
              extensionBridge: extensionBridge.status(),
              outboxCount: outboxPending,
              outboxSummary: { pending: outboxPending, failed: outboxFailed, total: outboxAll.length },
              recentEvents,
            }),
          );
        }
        if (route === '/api/events/hub') {
          return json(res, 200, security.redactSecrets(eventHub.status()));
        }
        if (route === '/api/extension/setup') {
          return json(res,200,companionSetupState({store,
            inventory:engine.browserManager.getBrowserInventory(),
            extensionDir:extensionBridge.status().extensionDir,
            registrations:inspectAllNativeMessagingRegistrations({dataDir:config.dataDir}),
          }));
        }
        if (route === '/api/extension/status') {
          return json(res, 200, security.redactSecrets({
            ...extensionBridge.status(),
            nativeMessagingRegistrations:inspectAllNativeMessagingRegistrations({dataDir:config.dataDir}),
          }));
        }
        if (route === '/api/cooperative/transports') {
          return json(
            res,
            200,
            security.redactSecrets(
              engine.transportFailover?.independenceMatrix?.() ?? { independentGroupCount: 0, groups: [], recentFailovers: [] },
            ),
          );
        }
        if (route === '/api/cooperative/methods') {
          return json(
            res,
            200,
            security.redactSecrets({
              eventHub: eventHub.status(),
              extensionBridge: extensionBridge.status(),
              transportIndependence: engine.transportFailover?.independenceMatrix?.() ?? null,
              channels: {
                whatsapp: whatsapp.status ?? 'disconnected',
                telegram: telegram.getStatus?.() ?? { enabled: false, running: false },
                mobileCompanion: { authorized: true, source: 'mobile-companion' },
                emailIntake: { authorized: true, source: 'email-intake' },
              },
            }),
          );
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
        if (route === '/api/browsers') {
          const plat = new URL(req.url || '/api/browsers', 'http://127.0.0.1').searchParams.get('platform');
          const allowedPlat = ['olx', 'facebook', 'lab'].includes(plat) ? plat : null;
          return json(res, 200, engine.browserManager.getBrowserInventory(allowedPlat));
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
          const parsedCustom = typeof custom === 'string' ? safeJsonParse(custom, {}) : (custom || {});
          return json(res, 200, {
            policy: SALES_POLICY,
            confirmed: store.getSetting('setup_rules_confirmed') === true || store.getSetting('setup_rules_confirmed') === 'true',
            custom: parsedCustom && typeof parsedCustom === 'object' ? parsedCustom : {},
          });
        }

        // Contas
        if (route === '/api/accounts') {
          return json(res, 200, store.listAccounts());
        }

        // Canais
        if (route === '/api/whatsapp/status') return json(res, 200, whatsapp.getStatus());
        if (route === '/api/telegram/status') return json(res, 200, telegram.getStatus());
        if(route==='/api/sales/config')return json(res,200,{autoReplyEnabled:getEffectivePolicy(store).autoReplyEnabled,primaryChannel:store.getSetting('sales.primary-channel','auto'),...inboxPreferences(store),livePublishingEnabled:isLiveMarketplaceEnabled()});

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
        if (route === '/api/ai/free-cloud/oauth/status') return json(res,200,aiRouter.freeCloudOAuth.status());
        if (route === '/api/ai/status') return json(res, 200, await aiRouter.getStatus());
        if (route === '/api/ai/gateway/status') {
          const status=await aiRouter.getStatus({skipProbes:true});
          return json(res,200,{...(status.freeGateway??{configured:false}),commercial:status.commercialGateway??null});
        }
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

        if(route==='/api/autonomy/promote'){
          if(!b||Object.keys(b).length!==1||!['A1','A2','A3','A4'].includes(b.target))return json(res,400,{error:'invalid_autonomy_request'});
          const outcome=autonomy.promote(b.target,{ready:autonomyReady()});
          return json(res,outcome.ok?200:409,outcome);
        }
        // Diagnóstico somente leitura em abas já autorizadas. Nunca comprova login ou publicação.
        if (route === '/api/extension/probe') {
          if (b && Object.keys(b).length !== 0) throw new HttpError('O teste da extensão não recebe comandos externos.', 400);
          const checks = await Promise.all(['olx','facebook'].map(async platform => {
            try {
              const response = await extensionBridge.executeCommandAndWait(
                { kind:'observe_fields', platform }, { platform, timeoutMs:6500 },
              );
              return { platform, state:response?.ok===true?'page_observable':'not_verified',
                fieldCount:Number.isInteger(response?.observation?.count)?response.observation.count:null };
            } catch (error) {
              return {platform,state:error?.errorClass==='external_restriction'?'external_restriction':'not_reachable',fieldCount:null};
            }
          }));
          return json(res,200,{checks,commercialProof:false});
        }
        // Descoberta limitada a anúncios próprios de celulares, sem criar anúncio ou enviar mensagens.
        if (route === '/api/listings/discover') {
          if (b && Object.keys(b).length !== 0) throw new HttpError('A busca não aceita ações nem dados de terceiros.', 400);
          return json(res, 200, await ownListings.sync());
        }
        // Existentes
        if (route === '/api/products') return json(res, 201, store.addProduct(normalizeProductPayload(b)));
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
          const result = await supervisor.run('manual-worker', async () => {
            const processed = await worker.processAll(30, {
              onProgress: () => supervisor.progress(),
              concurrency: workerConcurrency(),
            });
            await notifications.flush({ onProgress: () => supervisor.progress() }).catch(() => {});
            return processed;
          });
          if (!result.accepted) throw new HttpError('Fila já está em processamento.', 409);
          return json(res, 200, result.value);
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
        if (route === '/api/diagnostics/support-report') {
          const reportId = randomUUID();
          const diagnostics = await runDiagnostics({ config, store, skipNetwork: false, skipBrowserLaunch: true });
          const jobs = store.listJobs();
          const jobCounts = Object.fromEntries(['queued','running','prepared','awaiting_verification','needs_attention','completed','failed'].map(status =>
            [status, jobs.filter(job => job.status === status).length]));
          const recentAudit=store.listAudit(30);
          const ai = await aiRouter.getStatus({ skipProbes: true });
          const extension = {
            connectedClients: extensionBridge.activeClients().length,
            activeClients: extensionBridge.activeClients().length,
            pendingCommands: extensionBridge.pendingCommandsCount?.() ?? 0,
            nativeMessagingStatus: extensionBridge.nativeMessagingStatus?.() ?? 'not_reported',
            nativeMessagingRegistrations:inspectAllNativeMessagingRegistrations({dataDir:config.dataDir}),
          };
          const report = buildSupportReport({
            reportId, generatedAt: new Date().toISOString(), diagnostics,
            appVersion: '0.2.1', releaseId: runtimeReleaseId(),
            accounts: store.listAccounts(), whatsapp: whatsapp.getStatus(), telegram: telegram.getStatus(),
            ai, extension, worker: worker.getStatus(), supervisor: supervisor.status(), jobCounts,
            recentJobs:jobs,recentAudit,
            livePublishingEnabled: isLiveMarketplaceEnabled(),
            setup: {
              completed: ['true',true].includes(store.getSetting('setup_completed')),
              rulesConfirmed: ['true',true].includes(store.getSetting('setup_rules_confirmed')),
            },
          });
          const bundle = createSupportReport({ dataDir: config.dataDir, report, id: () => reportId });
          store.audit('diagnostics.support_report_created', { reportId, sha256: bundle.sha256 });
          lastDiagnostics = diagnostics;
          return json(res, 201, bundle);
        }
        if (route === '/api/provision/run') {
          const status = await provisioner.runProvisioning({
            installBrowserIfMissing: b.installBrowserIfMissing !== false,
          });
          return json(res, 200, status);
        }
        if (route === '/api/provision/browser') {
          const component = await provisioner.provisionBrowser({
            maxRetries: Number.isInteger(b.maxRetries) ? Math.max(1, Math.min(3, b.maxRetries)) : 2,
            forceChromium: b.forceChromium === true,
          });
          return json(res, 200, {
            component,
            status: provisioner.getStatus(),
            browsers: engine.browserManager.getBrowserInventory(),
          });
        }

        // Setup
        if (route === '/api/setup/complete') {
          store.setSetting('setup_completed', 'true');
          store.audit('setup.completed', {});
          return json(res, 200, { completed: true });
        }
        if (route === '/api/setup/rules') {
          if(b?.inboxIntervalMinutes!==undefined&&!INBOX_INTERVAL_MINUTES.includes(b.inboxIntervalMinutes))throw new HttpError('Escolha um intervalo de atendimento valido.');
          if(b?.inboxIntervalMinutes!==undefined)store.setSetting('sales.inbox-interval-minutes',b.inboxIntervalMinutes);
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
          const allowedBrowsers = new Set(['chrome', 'msedge', 'chromium', 'brave', 'opera', 'vivaldi']);
          const preferredBrowser = typeof b.preferredBrowser === 'string' && allowedBrowsers.has(b.preferredBrowser)
            ? b.preferredBrowser
            : null;
          const connectPromise = adapter.connectAccount({ ...b, preferredBrowser });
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
          const browserInventory = engine.browserManager.getBrowserInventory(platformId);
          return json(res, 200, {
            account,
            result,
            connected: isConnected,
            status: accountStatus,
            browserChannel: result?.browserChannel || null,
            browserInventory,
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
        if (route === '/api/whatsapp/repair-session') {
          if (b.confirm !== true) throw new HttpError('Confirme o backup e o novo pareamento.', 400);
          const current = whatsapp.getStatus();
          if (current.status === 'connected' || current.status === 'connecting') {
            throw new HttpError('O WhatsApp está conectado ou conectando. O reparo foi interrompido.', 409);
          }
          // Uma sessão cifrada pode cair com "unknown"/"connectionClosed" após badSession.
          // O titular solicitou reparo explícito, e o backup é verificado antes de apagar auth.
          if (!['error','disconnected','logged_out'].includes(current.status)) {
            throw new HttpError('O reparo só é permitido para uma conexão inativa.', 409);
          }
          if (!whatsapp.hasSavedSession?.()) throw new HttpError('Não há sessão antiga para reparar. Gere um QR Code normal.', 409);
          const backup = createBackup({store,dataDir:config.dataDir});
          const verifiedBackup=verifyBackupFile(backup.filePath,backup.sha256);
          if(verifiedBackup.bundle.includesSessions!==false)throw new HttpError('Backup com conteúdo inesperado. A sessão antiga continua intacta.',500);
          if (!whatsapp.preserveAuthForRepair?.()) {
            throw new HttpError('O backup dos dados foi criado, mas a sessão cifrada não pôde ser preservada. A sessão antiga continua intacta.', 500);
          }
          await whatsapp.disconnect({clearAuth:true});
          let status;
          let pairingStarted=true;
          try{status=await whatsapp.connect({mode:'qr'});}
          catch{status=whatsapp.getStatus();pairingStarted=false;}
          store.audit('whatsapp.session_repair_started',{backupSha256:backup.sha256,credentialSnapshot:true,pairingStarted});
          return json(res,200,{
            status,
            backup:{fileName:path.basename(backup.filePath),sha256:backup.sha256,includesSessions:false},
            credentialSnapshot:true,
            pairingStarted,
          });
        }

        if(route==='/api/sales/config'){
          if(typeof b.autoReplyEnabled!=='boolean'||!['auto','whatsapp','telegram'].includes(b.primaryChannel))throw new HttpError('Configuração comercial inválida.');
          if(b.inboxIntervalMinutes!==undefined&&!INBOX_INTERVAL_MINUTES.includes(b.inboxIntervalMinutes))throw new HttpError('Escolha um intervalo de atendimento valido.');
          store.transaction(()=>{const previous=store.getSetting('sales.rules',{});store.setSetting('sales.rules',{...previous,autoReplyEnabled:b.autoReplyEnabled});store.setSetting('sales.primary-channel',b.primaryChannel);if(b.inboxIntervalMinutes!==undefined)store.setSetting('sales.inbox-interval-minutes',b.inboxIntervalMinutes);store.audit('sales.config.updated',{autoReplyEnabled:b.autoReplyEnabled,primaryChannel:b.primaryChannel,...inboxPreferences(store)});});
          return json(res,200,{autoReplyEnabled:b.autoReplyEnabled,primaryChannel:b.primaryChannel,...inboxPreferences(store),livePublishingEnabled:isLiveMarketplaceEnabled()});
        }
        if (route === '/api/sales/live-mode') {
          if (b.enabled === false) {
            config.livePublishingEnabled = false;
            store.setSetting('sales.live-mode-enabled', false);
            try { if (fs.existsSync(localAuthFile)) fs.unlinkSync(localAuthFile); } catch {}
            store.audit('sales.live_mode.disabled', {});
            return json(res, 200, {
              livePublishingEnabled: false,
              authorizedPlatforms: [],
              readiness: setupReadiness({ store, config, provisioner, whatsapp, telegram, operationAuthorizationPolicy, aiStatus: await aiRouter.getStatus({ skipProbes: true }) }),
            });
          }
          if (b.enabled !== true || b.confirmOwnerAuthorization !== true) {
            throw new HttpError('Confirmação explícita do titular obrigatória para ativar o modo comercial real.');
          }
          const rulesOk = [true, 'true'].includes(store.getSetting('setup_rules_confirmed'));
          if (!rulesOk) {
            throw new HttpError('Confirme as regras comerciais de segurança antes de ativar a operação real.');
          }
          const requested = Array.isArray(b.platforms) && b.platforms.length
            ? b.platforms.filter((p) => ['olx', 'facebook'].includes(p))
            : ['olx', 'facebook'];
          const grants = [];
          const authorizedPlatforms = [];
          const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
          const nowIso = new Date().toISOString();
          for (const plat of requested) {
            const acc = store.getAccount(plat);
            const digest = browserSessionDigest(config.dataDir, plat);
            if (acc?.status === 'connected' && acc.hasSession && acc.id && digest) {
              grants.push({
                platform: plat,
                transport: 'browser',
                accountId: acc.id,
                sessionDigest: digest,
                permissionReference: `owner-desktop-authorization-${plat}-${Date.now()}`,
                expiresAt,
                operations: [...commercialOperations],
              });
              authorizedPlatforms.push(plat);
            }
          }
          if (!grants.length) {
            throw new HttpError('Nenhuma conta conectada com sessão verificada em disco. Conecte e clique em "Verificar sessão" na OLX ou Facebook primeiro.');
          }
          const tmpAuth = `${localAuthFile}.tmp-${process.pid}`;
          fs.writeFileSync(tmpAuth, JSON.stringify({ schema: 1, updatedAt: nowIso, grants }, null, 2), { mode: 0o600 });
          fs.renameSync(tmpAuth, localAuthFile);
          config.marketplaceAuthorizationFile = localAuthFile;
          config.livePublishingEnabled = true;
          const prevHom = store.getSetting('homologation.platforms', {}) || {};
          const nextHom = { ...prevHom };
          for (const plat of authorizedPlatforms) {
            nextHom[plat] = {
              ...(prevHom[plat] || {}),
              homologatedOperations: [...commercialOperations],
              ownerActivatedAt: nowIso,
            };
          }
          store.transaction(() => {
            store.setSetting('sales.live-mode-enabled', true);
            store.setSetting('homologation.platforms', nextHom);
            store.audit('sales.live_mode.enabled', { platforms: authorizedPlatforms, expiresAt });
          });
          return json(res, 200, {
            livePublishingEnabled: isLiveMarketplaceEnabled(),
            authorizedPlatforms,
            expiresAt,
            readiness: setupReadiness({ store, config, provisioner, whatsapp, telegram, operationAuthorizationPolicy, aiStatus: await aiRouter.getStatus({ skipProbes: true }) }),
          });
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
          const listingForReply=conv.listingId?store.getListing(conv.listingId):null;
          const sellerProduct=store.getProduct(conv.productId);
          const candidateText=validateOutboundText(b.text??b.body);
          const sellerCounterCents=sellerAuthorizedQuote({text:candidateText,product:sellerProduct,listing:listingForReply});
          let text;
          try{text=guardBuyerReply({text:candidateText,product:sellerProduct,listing:listingForReply,quoteCents:sellerCounterCents});}
          catch{throw new HttpError('Resposta não passou na conferência comercial.',422);}
          if(store.getSetting('sales.confirmed-sold.'+conv.productId,false))throw new HttpError('Venda já confirmada; atendimento encerrado.',409);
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
            payload: { conversationId, body: text, messageId: added.message?.id || null,sourceMessageId:source?.externalId,manualSellerReply:true,...(sellerCounterCents!==null?{sellerCounterCents}:{}) },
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
        const reopenSale=route.match(/^\/api\/sales\/([^/]+)\/reopen$/);
        if(reopenSale){
          const outcome=saleSignals.reopen(reopenSale[1],b.idem_key,{falseSale:b.reason==='false_sale'});
          return json(res,outcome.blocked?409:200,outcome);
        }
        const saleReceipt=route.match(/^\/api\/sales\/([^/]+)\/receipt$/);
        if(saleReceipt){
          if(typeof b.idem_key!=='string'||!/^[a-zA-Z0-9:_-]{1,160}$/.test(b.idem_key))throw new HttpError('Informe uma chave de idempotência válida.',400);
          const signal=saleSignals.find(saleReceipt[1]);
          if(!signal)throw new HttpError('Sinal de venda não encontrado.',404);
          const previous=saleSignals.receiptRequest(signal.id,b.idem_key);
          if(previous)return json(res,200,previous);
          const proof=await scanUploadedPixReceipt({mime:b.mime,base64:b.base64});
          const outcome=saleSignals.attachReceipt(signal.id,proof,{idempotencyKey:b.idem_key});
          return json(res,200,{id:outcome.id,state:outcome.state,score:outcome.score});
        }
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
        if (route === '/api/ai/free-cloud/oauth/start') {
          if(b.consent!==true)return json(res,400,{error:'Autorize o uso de inteligência na nuvem.'});
          return json(res,200,await aiRouter.freeCloudOAuth.start());
        }
        if (route === '/api/ai/free-cloud/oauth/cancel') return json(res,200,aiRouter.freeCloudOAuth.cancel());
        if (route === '/api/ai/free-cloud/connect') {
          if(b.consent!==true)return json(res,400,{error:'Autorize o uso de inteligência na nuvem.'});
          aiRouter.freeCloudOAuth.cancel();
          return json(res,200,await aiRouter.connectFreeCloud(b.apiKey,{provider:b.provider,accountId:b.accountId}));
        }
        if (route === '/api/ai/free-cloud/test') return json(res,200,await aiRouter.testFreeCloud());
        if (route === '/api/ai/free-cloud/disconnect') return json(res,200,await aiRouter.disconnectFreeCloud());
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
          const backupsDir = config.paths?.backupsDir || path.join(config.dataDir, 'backups');
          const safePath = resolveSafeBackupRestorePath(backupsDir, b.filePath);
          const result = await supervisor.run('backup-restore', () =>
            restoreBackup(safePath, {
              store,
              dataDir: config.dataDir,
              expectedSha256: b.sha256 || null,
            }),
          );
          if (!result.accepted) throw new HttpError('Restauração bloqueada: fila em execução.', 409);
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
          const { errors, warnings } = validateOfflineSkillSteps(steps);
          return json(res, 200, {
            ok: errors.length === 0,
            mode: 'offline_ir_validation',
            realBrowserTested: false,
            errors,
            warnings,
            stepCount: steps.length,
            skillId: skill.id,
          });
        }

        if (route === '/api/events/ingest') {
          const result = eventHub.ingest({
            source: b.source,
            eventType: b.eventType,
            platform: b.platform || 'system',
            correlationId: b.correlationId || null,
            idempotencyKey: b.idempotencyKey || null,
            payload: b.payload && typeof b.payload === 'object' ? b.payload : {},
          });
          return json(res, result.accepted ? 200 : 202, security.redactSecrets(result));
        }

        if (route === '/api/extension/heartbeat') {
          const headerToken = req.headers['x-desapega-extension-token'];
          if (headerToken && !extensionBridge.validateToken(headerToken)) {
            throw new HttpError('Token da extensão inválido.', 403);
          }
          return json(res, 200, security.redactSecrets(extensionBridge.recordHeartbeat(b)));
        }

        if (route === '/api/extension/event') {
          const headerToken = req.headers['x-desapega-extension-token'];
          if (headerToken && !extensionBridge.validateToken(headerToken)) {
            throw new HttpError('Token da extensão inválido.', 403);
          }
          if(b?.payload?.eventType==='InboxChangedHint'){
            const platform=parseInboxHint(b);
            if(!headerToken||!extensionBridge.validateToken(headerToken)||!platform)return json(res,403,{error:'Sinal de inbox não autorizado.'});
            const client=extensionBridge.activeClients().find(c=>c.clientId===b.clientId);
            if(!client?.marketplaceTabs?.some(t=>{try{
              const tab=new URL(t.url);tab.search='';tab.hash='';
              return inboxHintPlatform(tab.href)===platform;
            }catch{return false;}}))return json(res,403,{error:'Aba de inbox não vinculada ao cliente.'});
            const result=extensionBridge.ingestExtensionEvent(b);
            const scheduled=result.ok===true&&result.hub?.accepted===true?scheduleAgentInbox({store,config,worker,authorize:browserPolicy,platformHint:platform}):[];
            return json(res,200,{ok:true,scheduled:scheduled.length});
          }
          return json(res, 200, security.redactSecrets(extensionBridge.ingestExtensionEvent(b)));
        }

        if (route === '/api/extension/register-manifests') {
          const ids = Array.isArray(b.chromeExtensionIds) ? b.chromeExtensionIds : [];
          if(b.confirm!==true||ids.length!==1||!/^[a-p]{32}$/.test(String(ids[0]||'')))throw new HttpError('Confirme o registro e informe o ID real da extensão.',400);
          const materialized = extensionBridge.materializeNativeHostFiles({ chromeExtensionIds: ids });
          return json(res, 200, security.redactSecrets(materialized));
        }
        if(route==='/api/extension/setup'){
          if(b.confirm!==true)throw new HttpError('Autorize a preparação apenas dos navegadores escolhidos.',400);
          const inventory=engine.browserManager.getBrowserInventory();
          const available=companionBrowserChoices(inventory).map(x=>x.id);
          if(!available.includes(b.olx)||!available.includes(b.facebook)||typeof b.autoOpen!=='boolean')throw new HttpError('Selecione navegadores instalados e confirme a opção de início automático.',400);
          const result=registerChosenCompanion({choice:{olx:b.olx,facebook:b.facebook,autoOpen:b.autoOpen},
            store,inventory:engine.browserManager.getBrowserInventory(),
            extensionDir:extensionBridge.status().extensionDir,
            registrations:inspectAllNativeMessagingRegistrations({dataDir:config.dataDir}),
            materialize:options=>extensionBridge.materializeNativeHostFiles(options),
            registerHost:props=>registerNativeMessagingHost({...props,dataDir:config.dataDir}),
          });
          return json(res,200,result);
        }
        if(route==='/api/extension/open-browser'){
          if(b.confirm!==true||!['extensions','olx','facebook'].includes(b.kind))throw new HttpError('Abra somente páginas oficiais e autorizadas.',400);
          const selected=store.getSetting(COMPANION_BROWSER_SETTING,{})||{};
          const browser= b.kind==='extensions' ? b.browser : selected[b.kind];
          if(!browser||b.kind!=='extensions'&&b.browser!==browser)throw new HttpError('Prepare o navegador escolhido para esta plataforma.',409);
          return json(res,200,launchSelectedCompanionBrowser({browser,kind:b.kind,
            inventory:engine.browserManager.getBrowserInventory()}));
        }
        if(route==='/api/extension/register-native-host'){
          if(b.confirm!==true)throw new HttpError('Confirme o registro do host para este navegador.',400);
          const extensionState=extensionBridge.status();
          const registered=registerNativeMessagingHost({
            browser:b.browser,extensionId:b.extensionId,confirmed:true,dataDir:config.dataDir,
            extensionDir:extensionState.extensionDir,
            materialize:options=>extensionBridge.materializeNativeHostFiles(options),
          });
          return json(res,200,security.redactSecrets(registered));
        }
        if (route === '/api/mobile/notification') {
          const result = await mobileCompanion.ingestNotification(b);
          return json(res, 200, security.redactSecrets(result));
        }

        if (route === '/api/mobile/command') {
          const result = await mobileCompanion.ingestSellerCommand(b);
          return json(res, 200, security.redactSecrets(result));
        }

        if (route === '/api/email/ingest') {
          const result = emailIntake.ingestEmail(b);
          return json(res, 200, security.redactSecrets(result));
        }

        if (route === '/api/cooperative/plan') {
          const objective = typeof b.objective === 'string' ? b.objective.trim() : '';
          if (!objective) {
            throw new HttpError('Objetivo obrigatório para planejamento cooperativo.', 400);
          }
          const platform = b.platform ? String(b.platform).trim() : 'lab';
          if (!['olx', 'facebook', 'lab'].includes(platform)) {
            throw new HttpError('Plataforma inválida para planejamento cooperativo.', 400);
          }
          const hardwareProfile =
            b.hardwareProfile ??
            engine.getCooperativeStatus?.()?.hardwareProfile ??
            engine.hardwareProfile ??
            null;
          const capabilities = b.capabilities ?? engine.capabilityRegistry?.snapshot?.() ?? null;
          const knownSkill =
            b.knownSkill ??
            engine.learningEngine?.getActiveQualified?.(platform, objective) ??
            null;
          const plan = engine.taskPlanner?.plan?.({
            objective,
            platform,
            knownSkill,
            hardwareProfile,
            capabilities,
          });
          return json(
            res,
            200,
            plan ?? {
              available: false,
              objective,
              platform,
              steps: [],
              reason: 'AdaptiveTaskPlanner indisponível no momento.',
            },
          );
        }

        if (route === '/api/cooperative/skills/rollback') {
          const platform = String(b.platform || '').trim();
          if (!['olx', 'facebook', 'lab'].includes(platform)) {
            throw new HttpError('Plataforma inválida para rollback cooperativo.', 400);
          }
          const operation = String(b.operation || 'publish').trim();
          if (!operation) {
            throw new HttpError('Operação obrigatória para rollback cooperativo.', 400);
          }
          const reason = String(b.reason || 'manual_rollback').trim().slice(0, 200);
          const result =
            typeof engine.rollbackSkill === 'function'
              ? engine.rollbackSkill(platform, operation, reason)
              : null;
          store.audit('cooperative.skill.rollback', {
            platform,
            operation,
            reason,
            rolledBack: Boolean(result),
          });
          return json(res, 200, {
            ok: Boolean(result),
            platform,
            operation,
            reason,
            result,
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
      const safeMessage = security.redactSecrets(String(e?.message || 'Erro interno'));
      console.error('[desapega]', safeMessage);
      if (!res.headersSent) json(res, status, { error: safeMessage });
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
    eventHub,
    agents,
    extensionBridge,
    mobileCompanion,
    emailIntake,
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
            agents.recover();
            agents.runSync('runtime.recover',()=>{worker.recoverOnStartup();notifications.recover();});
            agents.audit();
            autonomy.tick({ready:autonomyReady()});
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
                    await agents.run('runtime.reconcile',()=>worker.reconcileAwaitingVerification?.({limit:2,onProgress:()=>supervisor.progress()}));
                  }
                }
                if(Date.now()>=nextAgentAuditAt){
                  nextAgentAuditAt=Date.now()+60_000;
                  agents.audit();autonomy.tick({ready:autonomyReady()});saleSignals.tick();
                  aiRouter.syncCommercialProvider?.().catch(()=>{});
                }
                });
              } catch {
                // Supervisor registra a falha sem reexecutar mutações incertas.
              }
            }, workerIntervalMs);
            workerTimer.unref?.();

            // Cheap local scheduler tick; actual browser reads respect the persisted interval.
            const syncIntervalMs = Math.min(30000, Number(config.syncInboxIntervalMs || 1200000));
            syncTimer = setInterval(() => {
              if (worker.isPaused()) return;
              try {
                scheduleAgentInbox({store,config,worker,authorize:browserPolicy});
              } catch {
                // ignora falha transitória de agendamento
              }
            }, syncIntervalMs);
            syncTimer.unref?.();
          }

          if (!config.disableAutoRestore) {
            aiRouter.restoreManagedRuntime?.().catch(()=>{});
            aiRouter.syncCommercialProvider?.().catch(()=>{});
          }
          if(!config.disableAutoRestore&&telegram.getStatus().enabled)telegram.start().catch(()=>{});
          if (!config.disableAutoRestore && whatsapp.hasSavedSession()) {
            whatsapp.autoRestoreIfSaved().catch(() => {});
          }
          // Abre o navegador pessoal somente com opt-in explícito salvo no perfil.
          // Sem importar cookies, executar CDP no perfil pessoal ou iniciar navegação em testes.
          if(!config.disableAutoRestore&&!config.disableBackgroundWorker&&config.port===4177){
            const saved=store.getSetting(COMPANION_BROWSER_SETTING,{})||{};
            if(saved.autoOpen===true&&saved.olx&&saved.facebook){
              const openTimer=setTimeout(()=>{
                const inventory=engine.browserManager.getBrowserInventory();
                for(const kind of ['olx','facebook']){
                  try{launchSelectedCompanionBrowser({browser:saved[kind],kind,inventory});}
                  catch{/* O navegador pode ter sido removido; manter o app operacional. */}
                }
              },1600);
              openTimer.unref?.();
            }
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
      await agents.close();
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
