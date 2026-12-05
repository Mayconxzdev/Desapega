import fs from 'node:fs';
import path from 'node:path';
import { getPlatform, isAllowedUrl } from './registry.js';
import { canCommitLiveAction, prepareListingCopy } from '../policy.js';
import { HybridAutomationEngine, detectSecurityChallenge } from '../automation/router.js';
import { classifyBrowserFailure } from '../automation/browser-manager.js';
import { replaySteps } from '../browser/replay.js';
import {validatePublishProcedure,validatePublishInputs} from '../browser/publish-procedure.js';
import {advanceCategoryPrelude} from '../browser/publish-wizard.js';
import {discoverPublishProcedure,isDiscoveredProcedure,verifyDiscoveredValues,waitAndDiagnosePublishForm,PUBLISH_COMMIT_LABELS} from '../browser/discover-publish.js';
import {PublishProcedureMemory} from '../browser/publish-procedure-memory.js';
import { runFacebookMarketplacePublishFlow } from './facebook-marketplace-flow.js';
import {readSellerInbox,sendVerifiedReply,inspectVerifiedReply} from './conversation-runtime.js';
import {updateVerifiedAvailability,inspectVerifiedAvailability} from './availability-runtime.js';
import {updateVerifiedEdit,inspectVerifiedEdit} from './edit-runtime.js';
import { listingIdentity, verifyListingCard, inspectListingCard, listingStatus, cardMatchesProduct } from './listing-evidence.js';
import { createMarketplaceAutomationPolicy } from './automation-policy.js';
import { ownListingScope, sameOwnListingScope, refreshTrackedManualListings } from '../sales/own-listings.js';
import { inspectNewPublication } from './publication-readback.js';

export const CONNECT_STATES = Object.freeze({
  OPENING_BROWSER: 'abrindo_navegador',
  BROWSER_STARTED: 'navegador_iniciado',
  LOADING_PAGE: 'carregando_pagina',
  WAITING_USER: 'aguardando_usuario',
  AUTHENTICATING: 'autenticando',
  VERIFYING_SESSION: 'verificando_sessao',
  CONNECTED: 'conectado',
  RECOVERABLE_FAILURE: 'falha_recuperavel',
  NEEDS_INTERVENTION: 'intervencao_necessaria',
});

const PLATFORM_SELECTORS = Object.freeze({
  olx: {
    authIndicator:
      '[data-testid="user-menu"], a[href*="meus-anuncios"], [data-testid="my-ads-list"], [data-ds-component="DS-Avatar"]',
    loginPrompt:
      'input[type="password"], a[href*="/login"], form[action*="login"], [data-testid="login-button"]',
    loginUrlPattern: /(\/login|accounts\.olx\.com\.br|conta\.olx\.com\.br|\/acesso|\/entrar)/i,
    listingItem:
      '[data-testid="listing-item"], .olx-ad-card, [data-ad-id], a[href*="olx.com.br/d/"]',
    publishButton:
      'button[type="submit"], [data-testid="publish-button"], button:has-text("Enviar anúncio"), button:has-text("Publicar")',
    publishedUrlPattern: /olx\.com\.br\/(?:.*-)?(\d{6,})/,
    inboxThread: '[data-testid="chat-thread"], .chat-thread-item, [data-testid="conversation-item"]',
    messageInput: 'textarea[name="message"], [data-testid="chat-input"], textarea[placeholder*="mensagem" i]',
    sendButton: 'button[type="submit"], [data-testid="chat-send"], button[aria-label*="Enviar" i]',
    messageItem: '[data-testid="chat-message"], .chat-message, [data-testid="message-bubble"]',
  },
  facebook: {
    authIndicator:
      'a[href*="/marketplace/you/selling"], [aria-label*="Seu perfil" i], [data-testid="marketplace_you_selling"]',
    loginPrompt:
      'input[type="password"], form[action*="login"], input[name="email"][type="text"]',
    loginUrlPattern: /(facebook\.com\/login|\/checkpoint)/i,
    listingItem:
      '[data-testid="marketplace-listing-item"], a[href*="/marketplace/item/"], div[role="listitem"]',
    publishButton:
      '[aria-label="Publicar"], [aria-label="Publish"], div[role="button"]:has-text("Publicar"), button[type="submit"]',
    publishedUrlPattern: /facebook\.com\/marketplace\/item\/(\d+)/,
    inboxThread: '[data-testid="mwthreadlist-item"], [role="row"], a[href*="/messages/t/"]',
    messageInput: '[role="textbox"][contenteditable="true"], textarea[aria-label*="mensagem" i]',
    sendButton:
      '[aria-label="Enviar"], [aria-label="Send"], [aria-label*="Pressione Enter" i]',
    messageItem: '[data-testid="message-container"], [role="gridcell"], div[dir="auto"]',
  },
  lab: {
    authIndicator: '#lab-user-authenticated, #lab-title',
    loginPrompt: '#lab-login-prompt',
    loginUrlPattern: /$^/,
    listingItem: '.lab-listing-item, [data-listing-id]',
    publishButton: '#lab-publish',
    publishedUrlPattern: /\/lab.*#?listing-(\w+)/,
    inboxThread: '.lab-thread',
    messageInput: '#lab-message-input',
    sendButton: '#lab-message-send',
    messageItem: '.lab-message',
  },
});

/**
 * Adaptador uniforme de marketplace com isolamento por plataforma,
 * portões rígidos de publicação, proteção contra duplicidade e transição
 * automática para modo assistido em desafios de segurança (CAPTCHA/2FA).
 */
export class MarketplaceAdapter {
  /**
   * @param {string} platformId `'olx' | 'facebook' | 'lab'`
   * @param {object} [deps]
   */
  constructor(platformId, deps = {}) {
    if (!['olx', 'facebook', 'lab'].includes(platformId)) {
      throw new Error('Adaptador somente OLX/Facebook/Lab');
    }
    this.platform = getPlatform(platformId);
    this.selectors = PLATFORM_SELECTORS[platformId];
    this.engine = deps.engine ?? new HybridAutomationEngine({ config: deps.config ?? {} });
    this.security = deps.security ?? null;
    this.store = deps.store ?? null;
    this.publishProcedureMemory=new PublishProcedureMemory(this.store);
    this.publishWizardMemory=new PublishProcedureMemory(this.store,{mode:'wizard'});
    this.operationAuthorizationPolicy=deps.operationAuthorizationPolicy??createMarketplaceAutomationPolicy({config:deps.config??{},store:this.store});
    this.dataDir = deps.dataDir ?? deps.config?.dataDir ?? path.resolve('./data');
    this.homologatedOperations = deps.homologatedOperations ?? null;
    this.policyConfig = {
      livePublishingEnabled: false,
      approved: false,
      validatedAdapter: false,
      complianceApproved: false,
      ...deps.policyConfig,
    };
    this.recordedBlocks = [];
  }

  /**
   * Verifica se uma operação específica está homologada nesta plataforma.
   * Substitui a suposição puramente global por portões granulares por plataforma e operação.
   * @param {string} operation
   * @param {object} [overrides]
   */
  isOperationHomologated(operation, overrides = {}) {
    if (this.platform.id === 'lab') return true;
    if (!this.operationAuthorizationPolicy(this.platform.id,operation).allowed) return false;

    const opsMap =
      overrides.homologatedOperations ??
      this.homologatedOperations ??
      this.#readStoreHomologatedOperations();

    if (opsMap) {
      if (Array.isArray(opsMap)) {
        return opsMap.includes(operation);
      }
      if (typeof opsMap === 'object' && Object.hasOwn(opsMap, operation)) {
        return Boolean(opsMap[operation]);
      }
    }

    return this.#isLiveAuthorized(overrides);
  }

  /**
   * Informa apenas as capacidades reais habilitadas no estado atual de homologação.
   */
  capabilities() {
    return {
      id: this.platform.id,
      name: this.platform.name,
      homepage: this.platform.homepage,
      createLocalDraft: true,
      openForManualDemonstration: true,
      inspectCurrentPage: this.operationAuthorizationPolicy(this.platform.id,'inspectCurrentPage').allowed,
      connectAccount: true,
      checkSession: true,
      prepareForm: this.operationAuthorizationPolicy(this.platform.id,'prepareForm').allowed,
      uploadPhotos: this.isOperationHomologated('uploadPhotos'),
      publishLive: this.isOperationHomologated('publish'),
      monitorInbox: this.isOperationHomologated('readInbox'),
      sendMessage: this.isOperationHomologated('sendMessage'),
      editLiveListing: this.isOperationHomologated('editListing'),
      updateAvailability: this.isOperationHomologated('updateAvailability'),
      closeLiveListing: this.isOperationHomologated('updateAvailability'),
    };
  }

  /**
   * Gate E.2–E.4: Retorna status detalhado por plataforma e operação
   * (`available`, `technicallyVerified`, `permitted`, `blockedReason`).
   * @param {string} operation
   */
  operationStatus(operation) {
    if (this.platform.id === 'lab') {
      return {
        platform: 'lab',
        operation,
        available: true,
        technicallyVerified: true,
        permitted: true,
        blockedReason: null,
      };
    }
    const policy=this.operationAuthorizationPolicy(this.platform.id,operation);
    if(!policy.allowed)return {
      platform:this.platform.id,
      operation,
      available:false,
      technicallyVerified:false,
      permitted:false,
      blockedReason:policy.reason,
    };
    const readOnlyOps = ['createLocalDraft', 'openForManualDemonstration', 'connectAccount', 'checkSession'];
    if (readOnlyOps.includes(operation)) {
      return {
        platform: this.platform.id,
        operation,
        available: true,
        technicallyVerified: true,
        permitted: true,
        blockedReason: null,
      };
    }
    const permitted = this.isOperationHomologated(operation);
    return {
      platform: this.platform.id,
      operation,
      available: permitted,
      technicallyVerified: permitted,
      permitted,
      blockedReason: permitted
        ? null
        : `Operação '${operation}' não homologada em ${this.platform.name}; requer aprovação ou modo assistido.`,
    };
  }

  /**
   * Lista todas as capacidades granulares da plataforma no contrato Gate E.
   */
  detailedCapabilities() {
    const ops = [
      'createLocalDraft',
      'inspectCurrentPage',
      'connectAccount',
      'checkSession',
      'prepareForm',
      'uploadPhotos',
      'publish',
      'listListings',
      'editListing',
      'updateAvailability',
      'readInbox',
      'sendMessage',
    ];
    return ops.map((op) => this.operationStatus(op));
  }

  /**
   * Prepara o rascunho local de anúncio respeitando as regras comerciais da plataforma.
   * @param {object} product
   */
  createDraft(product) {
    if (this.platform.id === 'lab') {
      return {
        title: product.title,
        priceCents: product.priceCents,
        description: [
          product.description,
          product.condition && `Estado: ${product.condition}`,
          'Pagamento: Pix ou dinheiro. Entrega em local público. Não aceito trocas.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        location: product.location,
        photos: [...(product.photos ?? [])],
        platform: 'lab',
      };
    }
    return prepareListingCopy(product, this.platform.id);
  }

  /**
   * Inspeção somente leitura da página atual (nunca lê senhas ou mensagens privadas).
   * @param {import('playwright').Page} page
   */
  async inspectCurrentPage(page) {
    const policy=this.operationAuthorizationPolicy(this.platform.id,'inspectCurrentPage');
    if(!policy.allowed)return {status:'assisted_required',reason:policy.reason};
    const url = page.url();
    if (!isAllowedUrl(this.platform.id, url)) {
      throw new Error('Janela fora do domínio permitido');
    }
    return {
      platform: this.platform.id,
      url,
      title: await page.title(),
      fields: await page
        .locator('input:not([type="password"]):not([type="hidden"]),textarea,select')
        .count(),
      buttons: await page.getByRole('button').count(),
      status: 'read_only_inspection',
    };
  }

  /**
   * Sinaliza externamente (ex.: botão "Terminei o login") que o usuário concluiu o login manual.
   */
  signalFinishLogin() {
    if (typeof this._resolveFinishLogin === 'function') {
      this._resolveFinishLogin();
      this._resolveFinishLogin = null;
    }
  }

  /**
   * Abre janela visível dedicada para login manual (nunca solicita senha no Desapega),
   * aguarda estado autenticado ou sinal explícito `finishLoginSignal` ("Terminei o login"),
   * salva `storageState` criptografado com DPAPI e verifica acesso à área restrita do vendedor.
   */
  async connectAccount(opts = {}) {
    const {
      page = null,
      context = null,
      storageStatePath = null,
      waitForAuth = null,
      finishLoginSignal = null,
      timeoutMs = 180_000,
      preferredBrowser = null,
      onStateChange = () => {},
    } = opts || {};

    const targetPath =
      storageStatePath ?? path.join(this.dataDir, 'sessions', `${this.platform.id}.state.enc`);

    const emitState = (state, detail = null) => {
      try {
        onStateChange({ platform: this.platform.id, state, detail });
      } catch {
        // Ignora erro de callback de UI
      }
    };

    const blockedLogin = (reasonCode, reason, { recoverable = false } = {}) => {
      emitState(CONNECT_STATES.NEEDS_INTERVENTION, reason);
      return {
        connected: false, platform: this.platform.id, status: 'assisted_required',
        state: CONNECT_STATES.NEEDS_INTERVENTION, reasonCode, blocked: true, recoverable, reason,
      };
    };

    emitState(CONNECT_STATES.OPENING_BROWSER);

    // Pré-checagem de DNS antes de tentar navegar para detectar impedimentos externos (ex.: NXDOMAIN)
    if (this.engine?.browserManager?.checkDns) {
      const dnsCheck = await this.engine.browserManager.checkDns(this.platform.homepage);
      if (!dnsCheck.ok) {
        emitState(CONNECT_STATES.RECOVERABLE_FAILURE, dnsCheck.reason);
        return {
          connected: false,
          platform: this.platform.id,
          status: 'falha_recuperavel',
          state: CONNECT_STATES.RECOVERABLE_FAILURE,
          reasonCode: dnsCheck.code,
          externalImpediment: true,
          recoverable: true,
          diagnosis: dnsCheck.reason,
          reason: dnsCheck.reason,
        };
      }
    }

    const runConnect = async (activeContext, activePage) => {
      emitState(CONNECT_STATES.BROWSER_STARTED);

      if (typeof activePage.goto === 'function') {
        emitState(CONNECT_STATES.LOADING_PAGE, this.platform.homepage);
        try {
          await activePage.goto(this.platform.homepage, {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
          });
        } catch (err) {
          const classified = classifyBrowserFailure(err);
          const diagnosis =
            classified.code === 'dns_error'
              ? `DNS local/rede não resolveu ${new URL(this.platform.homepage).hostname} — impedimento externo de rede.`
              : classified.messagePtBr;
          emitState(CONNECT_STATES.RECOVERABLE_FAILURE, diagnosis);
          return {
            connected: false,
            platform: this.platform.id,
            status: 'falha_recuperavel',
            state: CONNECT_STATES.RECOVERABLE_FAILURE,
            reasonCode: classified.code,
            externalImpediment: classified.code === 'dns_error',
            recoverable: true,
            diagnosis,
            reason: diagnosis,
          };
        }
      }

      const challenge = await detectSecurityChallenge(activePage);
      if (challenge.detected) {
        this.#recordBlock('connectAccount', challenge.reason, activePage.url());
        return blockedLogin('login_security_challenge', 'A plataforma solicitou uma verificação ou restringiu o acesso.', { recoverable: true });
      }

      emitState(CONNECT_STATES.WAITING_USER);
      let windowClosedManually = false;
      const onManualClose = () => {
        windowClosedManually = true;
      };
      if (typeof activeContext?.on === 'function') {
        activeContext.on('close', onManualClose);
      }

      const authOutcome = await this.#waitUntilAuthenticated(
        activePage,
        waitForAuth,
        timeoutMs,
        finishLoginSignal,
        () => windowClosedManually
      );

      if (authOutcome === 'identity_provider_rejected') {
        return blockedLogin(authOutcome, 'O provedor de login recusou esta sessão.');
      }
      if (authOutcome === 'platform_access_denied') {
        this.#recordBlock('connectAccount', authOutcome, activePage.url());
        return blockedLogin(authOutcome, 'A plataforma recusou o acesso à conta.');
      }
      if (windowClosedManually || authOutcome === 'window_closed') {
        const msg = 'Janela do navegador fechada manualmente antes da confirmação de login.';
        emitState(CONNECT_STATES.RECOVERABLE_FAILURE, msg);
        return {
          connected: false,
          platform: this.platform.id,
          status: 'window_closed_by_user',
          state: CONNECT_STATES.RECOVERABLE_FAILURE,
          reasonCode: 'window_closed',
          recoverable: true,
          reason: msg,
        };
      }

      if (!authOutcome) {
        const msg = 'Login manual não concluído dentro do tempo limite. A janela permanece disponível para nova tentativa.';
        emitState(CONNECT_STATES.RECOVERABLE_FAILURE, msg);
        return {
          connected: false,
          platform: this.platform.id,
          status: 'auth_timeout',
          state: CONNECT_STATES.RECOVERABLE_FAILURE,
          reasonCode: 'not_logged_in',
          recoverable: true,
          reason: msg,
        };
      }

      emitState(CONNECT_STATES.VERIFYING_SESSION);
      // Verifica acesso à área restrita de anúncios/vendas (positivo + negativo) antes de persistir sessão
      let sellingAreaVerified = true;
      if (typeof activePage.goto === 'function' && this.platform.sellingUrl) {
        const separate=typeof activeContext?.newPage==='function';
        const verifyPage=separate ? await activeContext.newPage() : activePage;
        try {
          await verifyPage.goto(this.platform.sellingUrl,{waitUntil:'domcontentloaded',timeout:30000});
          if (isAllowedUrl(this.platform.id, verifyPage.url())) {
            const challenge = await detectSecurityChallenge(verifyPage);
            if (challenge.detected) {
              this.#recordBlock('connectAccount', challenge.reason, verifyPage.url());
              return blockedLogin('selling_area_restricted', 'A plataforma restringiu o acesso à área dos seus anúncios.');
            }
            sellingAreaVerified = await this.#hasAuthIndicator(verifyPage);
          } else {
            sellingAreaVerified = false;
          }
        } finally { if(separate) await verifyPage.close().catch(()=>{}); }
      }

      if (!sellingAreaVerified) {
        const msg = 'Sessão não confirmada na área restrita de anúncios após login.';
        emitState(CONNECT_STATES.RECOVERABLE_FAILURE, msg);
        return {
          connected: false,
          platform: this.platform.id,
          status: 'not_authenticated',
          state: CONNECT_STATES.RECOVERABLE_FAILURE,
          reasonCode: 'not_logged_in',
          sellingAreaVerified: false,
          recoverable: true,
          reason: msg,
        };
      }

      const rawState =
        typeof activeContext?.storageState === 'function'
          ? await activeContext.storageState()
          : { cookies: [], origins: [] };
      const savedPath = await this.#saveEncryptedStorageState(targetPath, rawState);

      emitState(CONNECT_STATES.CONNECTED);
      return {
        connected: true,
        platform: this.platform.id,
        status: 'connected',
        state: CONNECT_STATES.CONNECTED,
        sellingAreaVerified,
        storageStatePath: savedPath,
        availableOperations: this.capabilities(),
      };
    };

    if (page) {
      return runConnect(context, page);
    }

    const { result, channel } = await this.engine.withSession(
      this.platform.id,
      async ({ context: ctx, page: p }) => runConnect(ctx, p),
      { headless: false, owner: 'connectAccount', keepOpenOnRecoverable: true, preferredBrowser }
    );
    return result && typeof result === 'object' ? { ...result, browserChannel: channel ?? result.browserChannel ?? null } : result;
  }

  /**
   * Verifica se a sessão salva continua autenticada sem criar anúncios.
   */
  async checkSession(opts = {}) {
    const { storageStatePath = null, page = null } = opts || {};
    const targetPath =
      storageStatePath ?? path.join(this.dataDir, 'sessions', `${this.platform.id}.state.enc`);

    let restoredState = null;
    if (fs.existsSync(targetPath)) {
      restoredState = await this.#loadEncryptedStorageState(targetPath);
    } else if (!page) {
      return {
        authenticated: false,
        platform: this.platform.id,
        status: 'not_connected',
        reason: 'Nenhuma sessão salva encontrada.',
        operations: this.capabilities(),
      };
    }

    const runCheck = async (activePage) => {
      if (typeof activePage.goto === 'function') {
        await activePage.goto(this.platform.sellingUrl ?? this.platform.homepage, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
      }
      if (!isAllowedUrl(this.platform.id, activePage.url())) {
        return {
          authenticated: false,
          platform: this.platform.id,
          status: 'domain_mismatch',
          reason: 'Redirecionado para fora do domínio permitido.',
        };
      }
      const challenge = await detectSecurityChallenge(activePage);
      if (challenge.detected) {
        this.#recordBlock('checkSession', challenge.reason, activePage.url());
        return {
          authenticated: false,
          platform: this.platform.id,
          status: 'assisted_required',
          blocked: true,
          reasonCode: 'selling_area_restricted',
          reason: 'A plataforma solicitou uma verificação ou restringiu o acesso à área dos seus anúncios.',
        };
      }
      const isAuth = await this.#hasAuthIndicator(activePage);
      return {
        authenticated: isAuth,
        platform: this.platform.id,
        status: isAuth ? 'authenticated' : 'session_expired',
        operations: this.capabilities(),
        hasSavedState: Boolean(restoredState),
      };
    };

    if (page) {
      return runCheck(page);
    }

    const { result } = await this.engine.withSession(
      this.platform.id,
      async ({ page: p }) => runCheck(p),
      { headless: true, owner: 'checkSession', storageState: restoredState }
    );
    return result;
  }

  async readOwnListingCards({ scope } = {}) {
    const platform = this.platform.id;
    if (platform === 'lab' || !this.store || this.operationAuthorizationPolicy(platform, 'listListings')?.allowed !== true
      || !sameOwnListingScope(scope, ownListingScope(this.store, this.dataDir, platform))) return { verified: false };
    const statePath = path.join(this.dataDir, 'sessions', platform + '.state.enc');
    const recordedPath = this.store.getAccountSession(platform)?.storageStatePath;
    if (!recordedPath || path.relative(path.resolve(statePath), path.resolve(recordedPath))) return { verified: false };
    const storageState = await this.#loadEncryptedStorageState(statePath);
    if (!sameOwnListingScope(scope, ownListingScope(this.store, this.dataDir, platform))) return { verified: false };

    const { result } = await this.engine.withSession(platform, async ({ page }) => {
      await page.goto(this.platform.sellingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const expected = new URL(this.platform.sellingUrl);
      const actual = new URL(page.url());
      if (actual.origin !== expected.origin || actual.pathname.replace(/\/$/, '') !== expected.pathname.replace(/\/$/, '')
        || (await detectSecurityChallenge(page)).detected || !await this.#hasAuthIndicator(page)) return { verified: false };
      const cards = await this.collectListingEvidence(page);
      if (this.operationAuthorizationPolicy(platform, 'listListings')?.allowed !== true
        || !sameOwnListingScope(scope, ownListingScope(this.store, this.dataDir, platform))) return { verified: false };
      return { verified: true, cards };
    }, { headless: false, owner: 'inspect-own-listings', storageState, privateSession: true });
    return result || { verified: false };
  }

  /**
   * Sessão de trabalho autenticada, exclusiva e restrita à operação autorizada.
   * O chamador não pode fornecer uma URL arbitrária nem ativar homologação via payload.
   */
  // Strictly read-only: positive evidence may resolve uncertainty, never absence or retry.
  async verifyExternalOperation(operation, opts = {}) {
    const policy=this.operationAuthorizationPolicy(this.platform.id,'verifyOperation');
    if(!policy.allowed)return {verified:false,reason:policy.reason};
    const allowed=opts.authorization;
    if(!this.operationAuthorizationPolicy(this.platform.id,operation).allowed)return {verified:false};
    if(!['publish','sendMessage','updateAvailability','editListing'].includes(operation)||
      !allowed?.livePublishingEnabled||!allowed?.homologatedOperations?.includes(operation))return {verified:false};
    const statePath=opts.storageStatePath ?? path.join(this.dataDir,'sessions',this.platform.id+'.state.enc');
    if(!fs.existsSync(statePath))return {verified:false};
    const state=await this.#loadEncryptedStorageState(statePath);
    const {result}=await this.engine.withSession(this.platform.id,async({page})=>{
      await page.goto(this.platform.sellingUrl,{waitUntil:'domcontentloaded',timeout:30000});
      if(!isAllowedUrl(this.platform.id,page.url())||(await detectSecurityChallenge(page)).detected||!await this.#hasAuthIndicator(page))return {verified:false};
      if(operation==='publish'){
        const confirmed=verifyListingCard({platform:this.platform.id,expectedUrl:opts.listingUrl,title:opts.title,priceCents:opts.priceCents,cards:await this.collectListingEvidence(page)});
        return confirmed?{verified:true,externalUrl:confirmed.url}:{verified:false};
      }
      if(operation==='sendMessage')return inspectVerifiedReply({page,platform:this.platform.id,...opts});
      if(operation==='editListing')return inspectVerifiedEdit({page,platform:this.platform.id,...opts});
      return inspectVerifiedAvailability({page,platform:this.platform.id,...opts});
    },{headless:false,owner:'reconcile',storageState:state,privateSession:true});
    return result||{verified:false};
  }

  async runAuthenticatedOperation(operation, opts = {}) {
    const supported = new Set(['publish', 'readInbox', 'sendMessage', 'updateAvailability', 'editListing']);
    if (!supported.has(operation)) throw new Error('Operação não suportada');
    const policy=this.operationAuthorizationPolicy(this.platform.id,operation);
    if(!policy.allowed)return {status:'assisted_required',reason:policy.reason,blocked:true,reasonCode:policy.reasonCode};
    const approved = opts.authorization ?? {};
    const originalBeforeCommit=opts.beforeCommit;
    opts={...opts,beforeCommit:async(...args)=>{
      if(!this.operationAuthorizationPolicy(this.platform.id,operation).allowed)throw Object.assign(Error('Marketplace authorization no longer valid.'),{code:'PERMISSION_DENIED'});
      return originalBeforeCommit?.(...args);
    }};
    if (this.platform.id !== 'lab' && (!approved.livePublishingEnabled || !approved.approved ||
        !approved.validatedAdapter || !approved.complianceApproved ||
        !Array.isArray(approved.homologatedOperations) || !approved.homologatedOperations.includes(operation))) {
      return { status: 'assisted_required', reason: 'Operação não autorizada/homologada.' };
    }
    const statePath = opts.storageStatePath ?? path.join(this.dataDir, 'sessions', `${this.platform.id}.state.enc`);
    if (this.platform.id !== 'lab' && !fs.existsSync(statePath)) {
      return { status: 'assisted_required', reason: 'Conecte a conta primeiro.' };
    }
    const state = fs.existsSync(statePath) ? await this.#loadEncryptedStorageState(statePath) : null;
    // Uma conversa precisa ser identificada antes de navegar; nunca responder à aba que estiver aberta.
    if (this.platform.id !== 'lab' && operation === 'sendMessage' && (!opts.threadId||!opts.listingUrl||!opts.sourceMessageId)) {
      return { status: 'assisted_required', reason: 'A identificação e navegação verificadas de conversas reais ainda precisam de homologação.' };
    }
    if (this.platform.id !== 'lab' && (['editListing','updateAvailability'].includes(operation)&&!opts.listingUrl)) {
      return { status: 'assisted_required', reason: 'Alteração de anúncio requer identificação e confirmação independentes ainda não homologadas.' };
    }

    const {result} = await this.engine.withSession(this.platform.id, async ({page}) => {
      await page.goto(this.platform.sellingUrl, {waitUntil:'domcontentloaded',timeout:30000});
      if (!isAllowedUrl(this.platform.id,page.url()) || (await detectSecurityChallenge(page)).detected ||
          !(await this.#hasAuthIndicator(page))) {
        return {status:'assisted_required', reason:'Sessão não autenticada ou verificação de segurança necessária.'};
      }
      const platform = this.platform.id;
      const inboxOperation = platform !== 'lab' && ['readInbox', 'sendMessage'].includes(operation);
      let inboxCursorKey = null;
      let trackedListings = inboxOperation ? this.store?.listListings({ platform }) || [] : [];
      if (inboxOperation && this.store && this.operationAuthorizationPolicy(platform, 'listListings')?.allowed === true) {
        const scope = ownListingScope(this.store, this.dataDir, platform);
        const expected = new URL(this.platform.sellingUrl);
        const actual = new URL(page.url());
        const scopedState = path.join(this.dataDir, 'sessions', platform + '.state.enc');
        if (scope && actual.origin === expected.origin && actual.pathname.replace(/\/$/, '') === expected.pathname.replace(/\/$/, '')
          && !path.relative(path.resolve(scopedState), path.resolve(statePath))) {
          const cards = await this.collectListingEvidence(page);
          const observed = refreshTrackedManualListings({
            store: this.store, dataDir: this.dataDir, platform, scope, cards, discover: operation === 'readInbox',
          });
          trackedListings = [...trackedListings.filter(item => !item.data?.manualOrigin), ...observed];
        } else {
          trackedListings = trackedListings.filter(item => !item.data?.manualOrigin);
        }
      } else if (inboxOperation) {
        trackedListings = trackedListings.filter(item => !item.data?.manualOrigin);
      }
      if (operation === 'readInbox' && inboxOperation && this.store) {
        const scope = ownListingScope(this.store, this.dataDir, platform);
        if (scope) inboxCursorKey = ['sales.inbox-cursor', platform, scope.accountId, scope.sessionDigest].join('.');
      }
      if (inboxOperation && operation === 'sendMessage') {
        const target = this.store?.listListings({ platform }).find(item =>
          listingIdentity(platform, item.externalUrl)?.url === listingIdentity(platform, opts.listingUrl)?.url);
        if (target?.data?.manualOrigin && !trackedListings.some(item => item.id === target.id)) {
          return { status: 'assisted_required', reason: 'O anúncio manual ou seu preço não pôde ser confirmado na conta.' };
        }
      }
      const url = operation === 'publish' ? this.platform.publishUrl :
        ['readInbox','sendMessage'].includes(operation) ? this.platform.inboxUrl : this.platform.sellingUrl;
      await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
      if (!isAllowedUrl(this.platform.id,page.url()) || (await detectSecurityChallenge(page)).detected) {
        return {status:'assisted_required',reason:'Página não autorizada ou verificação de segurança necessária.'};
      }
      if (platform !== 'lab' && operation === 'readInbox') {
        const read = await readSellerInbox({
          page, platform, listings: trackedListings,
          cursor: inboxCursorKey ? this.store.getSetting(inboxCursorKey, null) : null,
        });
        if (inboxCursorKey && read.nextCursor) this.store.setSetting(inboxCursorKey, read.nextCursor);
        return read;
      }
      if(this.platform.id!=='lab' && operation==='sendMessage') return sendVerifiedReply({page,platform:this.platform.id,...opts});
      if(this.platform.id!=='lab' && operation==='editListing')return updateVerifiedEdit({page,platform:this.platform.id,...opts});
      if(this.platform.id!=='lab' && operation==='updateAvailability') return updateVerifiedAvailability({page,platform:this.platform.id,...opts});
      return await this[operation]({...opts,...approved,page,fallbackToAssisted:true});
    },{headless:false,owner:`operation:${operation}`,storageState:state});
    return result;
  }

  /**
   * Prepara o formulário de anúncio na plataforma usando passos ensinados ou seletores padrão.
   */
  async prepareForm({ page, product = null, draft = null, skill = null, params = null } = {}) {
    const policy=this.operationAuthorizationPolicy(this.platform.id,'prepareForm');
    if(!policy.allowed)return {status:'assisted_required',platform:this.platform.id,draft:draft??(product?this.createDraft(product):{}),reason:policy.reason};
    if (!page) throw new Error('Página do navegador é obrigatória para preparar formulário.');
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }

    const challenge = await detectSecurityChallenge(page);
    if (challenge.detected) {
      this.#recordBlock('prepareForm', challenge.reason, page.url());
      return {
        status: 'assisted_required',
        blocked: true,
        reason: challenge.reason,
      };
    }

    const resolvedDraft = draft ?? (product ? this.createDraft(product) : {});
    const templateParams = params ?? {
      title: resolvedDraft.title ?? '',
      price: resolvedDraft.priceCents ? resolvedDraft.priceCents / 100 : resolvedDraft.price,
      description: resolvedDraft.description ?? '',
      location: resolvedDraft.location ?? '',
      photos: resolvedDraft.photos ?? [],
    };

    if (skill?.steps?.length) {
      return replaySteps(page, {
        platform: this.platform.id,
        steps: skill.steps,
        params: templateParams,
        engine: this.engine,
      });
    }

    // Sem procedimento ensinado, nunca retornar `prepared` falso
    return {
      status: 'assisted_required',
      platform: this.platform.id,
      draft: resolvedDraft,
      reason: 'Nenhum procedimento ensinado disponível; prepare o formulário manualmente ou grave no Teach Studio.',
    };
  }

  /**
   * Realiza upload de fotos no formulário do anúncio (sujeito ao portão de plataforma real).
   */
  async uploadPhotos({ page, photos = [], selector = 'input[type="file"]' } = {}) {
    const policy=this.operationAuthorizationPolicy(this.platform.id,'uploadPhotos');
    if(!policy.allowed)return {status:'assisted_required',operation:'uploadPhotos',blocked:true,reason:policy.reason};
    if (!page) throw new Error('Página do navegador é obrigatória para upload.');
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }
    if (!Array.isArray(photos) || photos.length === 0) {
      throw new Error('Fotos não informadas');
    }
    if (photos.length > 20) {
      throw new Error('Máximo interno de 20 fotos excedido.');
    }

    const challenge = await detectSecurityChallenge(page);
    if (challenge.detected) {
      this.#recordBlock('uploadPhotos', challenge.reason, page.url());
      return {
        status: 'assisted_required',
        blocked: true,
        reason: challenge.reason,
      };
    }

    if (this.platform.id !== 'lab' && !this.isOperationHomologated('uploadPhotos')) {
      return {
        status: 'needs_human_approval',
        reason: 'Upload em plataforma real requer homologação e aprovação explícita.',
      };
    }

    const fileInput = page.locator(selector);
    if ((await fileInput.count()) !== 1) {
      throw new Error('Campo de upload de fotos ausente ou ambíguo.');
    }
    await fileInput.setInputFiles(photos, { timeout: 10000 });
    return { status: 'uploaded', count: photos.length };
  }

  /**
   * Publica um anúncio na plataforma.
   * Estritamente bloqueado sem homologação (`canCommitLiveAction` + `livePublishingEnabled`),
   * verifica duplicidade via `listListings` antes de tentar novamente após falha e
   * retorna URL/ID verificados.
   */
  async publish({
    page = null,
    product = null,
    draft = null,
    skill = null,
    approved = this.policyConfig.approved,
    validatedAdapter = this.policyConfig.validatedAdapter,
    complianceApproved = this.policyConfig.complianceApproved,
    livePublishingEnabled = this.policyConfig.livePublishingEnabled,
    homologatedOperations = null,
    fallbackToAssisted = false,
    retryAfterFailure = false,
    beforeCommit = null,
  } = {}) {
    const platformPolicy=this.operationAuthorizationPolicy(this.platform.id,'publish');
    if(!platformPolicy.allowed){
      if(fallbackToAssisted)return {status:'assisted_required',operation:'publish',reason:platformPolicy.reason};
      throw new Error(platformPolicy.reason);
    }
    if (
      !this.isOperationHomologated('publish', {
        approved,
        validatedAdapter,
        complianceApproved,
        livePublishingEnabled,
        homologatedOperations,
      })
    ) {
      if (fallbackToAssisted) {
        return {
          status: 'assisted_required',
          operation: 'publish',
          reason: 'Publicação não homologada na plataforma; redirecionado para modo assistido.',
        };
      }
      throw new Error('Publicação real não homologada; ação bloqueada.');
    }
    if (!page) {
      throw new Error('Página do navegador é obrigatória para publicação.');
    }
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }

    const challenge = await detectSecurityChallenge(page);
    if (challenge.detected) {
      this.#recordBlock('publish', challenge.reason, page.url());
      return {
        status: 'assisted_required',
        blocked: true,
        reason: challenge.reason,
      };
    }

    const resolvedDraft = draft ?? (product ? this.createDraft(product) : null);

    // Antes de tentar novamente após falha, verifica anúncios existentes para evitar duplicidade
    if (retryAfterFailure && resolvedDraft?.title && this.platform.id === 'lab') {
      const existing = await this.listListings({ page });
      const duplicate = existing.find(
        (item) =>
          item.title &&
          item.title.trim().toLowerCase() === resolvedDraft.title.trim().toLowerCase()
      );
      if (duplicate) {
        return {
          status: 'already_published',
          deduplicated: true,
          platform: this.platform.id,
          listingId: duplicate.id,
          listingUrl: duplicate.url,
        };
      }
    }

    const params={title:resolvedDraft?.title,price:resolvedDraft?.priceCents/100,description:resolvedDraft?.description,location:resolvedDraft?.location,photos:resolvedDraft?.photos,condition:resolvedDraft?.condition??product?.condition,brand:resolvedDraft?.brand??product?.brand,category:resolvedDraft?.category??product?.category};
    let discovered=false,procedureSource=null,learnedIR=null,wizardPrelude=null,learningMemory=this.publishProcedureMemory;
    let beforeCards=null;
    const originalCommit=beforeCommit;
    if(this.platform.id!=='lab'&&typeof originalCommit==='function'){
      beforeCommit=async()=>{
        // Snapshot before the durable commit. Failure to observe is not proof
        // of absence, and will disable URL-less post-submit identification.
        let observer;
        try{
          observer=await page.context().newPage();
          await observer.goto(this.platform.sellingUrl,{waitUntil:'domcontentloaded',timeout:30000});
          if(!(await detectSecurityChallenge(observer)).detected&&await this.#hasAuthIndicator(observer))beforeCards=await this.collectListingEvidence(observer);
        }catch{beforeCards=null;}finally{await observer?.close().catch(()=>{});}
        await originalCommit();
      };
    }
    if(this.platform.id!=='lab'&&!skill?.steps?.length){
      if(!this.operationAuthorizationPolicy(this.platform.id,'prepareForm').allowed||!this.operationAuthorizationPolicy(this.platform.id,'uploadPhotos').allowed)return {status:'assisted_required',reason:'Preparação ou fotos não habilitadas.'};
      if(typeof page?.locator==='function'){
        try{await page.locator('input,textarea,select,[role="combobox"],[contenteditable="true"]').first().waitFor({state:'attached',timeout:8000});}catch{}
      }
      const hasCommit=(await Promise.all(PUBLISH_COMMIT_LABELS.map(name=>page.getByRole('button',{name,exact:true}).count()))).some(Boolean);
      skill=hasCommit?await this.publishProcedureMemory.lookup(page,this.platform.id,params).catch(()=>null):null;
        procedureSource=skill?(skill.rollbackRevision?'learned-rollback':'learned'):'discovered';
      skill??=await discoverPublishProcedure(page,this.platform.id,params).catch(()=>null);
      if(!skill&&typeof beforeCommit==='function'&&approved&&validatedAdapter&&complianceApproved&&livePublishingEnabled&&Array.isArray(homologatedOperations)&&['publish','uploadPhotos'].every(o=>homologatedOperations.includes(o))&&validatePublishInputs(params,path.join(this.dataDir,'uploads'))){
        const wizard=await advanceCategoryPrelude(page,this.platform.id,params,{authorized:()=>['prepareForm','uploadPhotos','publish'].every(op=>this.operationAuthorizationPolicy(this.platform.id,op).allowed),compileFinal:prelude=>this.publishWizardMemory.lookup(page,this.platform.id,params,prelude)}).catch(()=>null);
        if(wizard){skill=wizard.skill;procedureSource=wizard.source;wizardPrelude=wizard.prelude;learningMemory=this.publishWizardMemory;}
      }
      discovered=isDiscoveredProcedure(skill);
      if(!discovered){
        if(this.platform.id==='facebook'&&typeof beforeCommit==='function'&&approved&&validatedAdapter&&complianceApproved&&livePublishingEnabled&&Array.isArray(homologatedOperations)&&['publish','uploadPhotos'].every(o=>homologatedOperations.includes(o))){
          const spaRes=await runFacebookMarketplacePublishFlow(page,{
            params,
            authorizedPublish:true,
            beforeCommit,
            uploadsDir:path.join(this.dataDir,'uploads'),
          }).catch(err=>({status:'assisted_required',reason:String(err?.message||err)}));
          if(spaRes?.status==='replayed'){
            procedureSource=spaRes.procedureSource||'facebook-marketplace-spa-v1';
            const evidence=await this.#verifyPublishedEvidence(page,resolvedDraft,beforeCards);
            if(!evidence.verified){
              return {
                status:'awaiting_verification',
                reconciliationRequired:true,
                platform:this.platform.id,
                listingId:evidence.listingId??null,
                listingUrl:evidence.listingUrl??page.url(),
                evidence,
                reason:'Publicação submetida no Facebook, mas URL/ID ainda não confirmados no DOM; aguardando reconciliação antes de qualquer retentativa.',
              };
            }
            return {
              status:'published',
              procedureSource,
              platform:this.platform.id,
              listingId:evidence.listingId,
              listingUrl:evidence.listingUrl,
              evidence,
            };
          }
          if(spaRes?.blocked)return spaRes;
          if(spaRes?.status==='assisted_required'&&spaRes?.reason)return spaRes;
        }
        const diag=await waitAndDiagnosePublishForm(page,this.platform.id,params).catch(()=>null);
        this.store?.audit?.('publish.form.unrecognized',{platform:this.platform.id,...(diag||{})});
        const detail=diag?` [encontrados: ${diag.found.join(', ')||'nenhum'} | faltando: ${diag.missing.join(', ')||'nenhum'} | publicar: ${diag.commitButton||'ausente'} | avancar: ${diag.nextButton||'ausente'}${diag.unknownRequired?' | campos obrigatorios extras':''}]`:'';
        return {status:'assisted_required',reason:'Formulário não reconhecido integralmente; nenhuma publicação iniciada.'+detail,diagnosis:diag};
      }
    }
    if (skill?.steps?.length) {
      const authorizedPublish=this.platform.id!=='lab' && validatePublishProcedure({platform:this.platform.id,skill,params,
        authorization:{approved,validatedAdapter,complianceApproved,livePublishingEnabled,homologatedOperations},
        uploadsDir:path.join(this.dataDir,'uploads'),discovered});
      if(this.platform.id!=='lab' && (!authorizedPublish||typeof beforeCommit!=='function')) return {status:'assisted_required',reason:'Procedimento de publicação/upload não validado ou sem registro de commit.'};
      if(discovered)learnedIR=await learningMemory.capture(page,this.platform.id,skill,wizardPrelude).catch(()=>null);
      const replayResult = await replaySteps(page, {
        platform: this.platform.id,
        steps: skill.steps,
        params: {
          title: resolvedDraft?.title ?? '',
          price: resolvedDraft?.priceCents ? resolvedDraft.priceCents / 100 : resolvedDraft?.price,
          description: resolvedDraft?.description ?? '',
          location: resolvedDraft?.location ?? '',
          photos: resolvedDraft?.photos ?? [],
          condition:params.condition,brand:params.brand,category:params.category,
        },
        engine: this.engine,
        authorizedPublish,beforeCommit:discovered?async()=>{if(!['prepareForm','uploadPhotos','publish'].every(op=>this.operationAuthorizationPolicy(this.platform.id,op).allowed)||!await verifyDiscoveredValues(page,this.platform.id,skill,params))throw Error('Formulário alterado antes da publicação.');await beforeCommit();}:beforeCommit,
      });
      if (replayResult.status !== 'replayed') return replayResult;
    } else {
      if (this.platform.id !== 'lab') return { status:'assisted_required', reason:'Publicação sem procedimento validado não é permitida.' };
      const pubBtn = page.locator(this.selectors.publishButton);
      if ((await pubBtn.count()) >= 1) {
        await pubBtn.click({ timeout: 10000 });
      }
    }

    const evidence = await this.#verifyPublishedEvidence(page, resolvedDraft,beforeCards);
    if (!evidence.verified) {
      return {
        status: 'awaiting_verification',
        reconciliationRequired: true,
        platform: this.platform.id,
        listingId: evidence.listingId ?? null,
        listingUrl: evidence.listingUrl ?? page.url(),
        evidence,
        reason: 'Publicação submetida, mas URL/ID ainda não confirmados no DOM; aguardando reconciliação antes de qualquer retentativa.',
      };
    }

    if(learnedIR){try{learningMemory.remember(learnedIR,evidence);}catch{/* learning must not change a confirmed effect */}}
    return {
      status: 'published',
      ...(procedureSource?{procedureSource}:{}),
      platform: this.platform.id,
      listingId: evidence.listingId,
      listingUrl: evidence.listingUrl,
      evidence,
    };
  }

  /**
   * Lista os anúncios visíveis na área de vendas da plataforma.
   */
  // Read-only extraction. Never infer active state or manufacture an ID.
  async collectListingEvidence(page) {
    const policy=this.operationAuthorizationPolicy(this.platform.id,'listListings');
    if(!policy.allowed)throw new Error(policy.reason);
    const expected=new URL(this.platform.sellingUrl);
    const actual=new URL(page.url());
    if (actual.hostname!==expected.hostname || actual.pathname.replace(/\/$/,'')!==expected.pathname.replace(/\/$/,'')) return [];
    const rows=await page.locator(this.selectors.listingItem).evaluateAll(els=>[...new Set(els.map(el=>el.closest('[data-ad-id],[data-listing-id],[data-testid="listing-item"],[data-testid="marketplace-listing-item"],.olx-ad-card') || el))].map(card=>{
      const links=[...(card.matches('a[href]')?[card]:[]),...card.querySelectorAll('a[href]')];
      const title=card.querySelector('[data-testid="listing-title"],[data-testid="ad-title"],h2,h3')?.innerText || '';
      const status=card.getAttribute('data-status') || card.querySelector('[data-testid="listing-status"],[data-testid="ad-status"]')?.innerText || '';
      const priceText = card.querySelector('[data-testid="listing-price"],[data-testid="ad-price"]')?.innerText || '';
      const category = card.getAttribute('data-category') || card.querySelector('[data-testid="listing-category"],[data-testid="ad-category"]')?.innerText || '';
      return {links:links.map(a=>a.href),title,text:card.innerText||'',status:status.trim(),active:false,priceText,category,visible:card.getClientRects().length>0};
    }));
    const mapped = rows.map(({links,...row})=>{const identities=[...new Set(links.map(link=>listingIdentity(this.platform.id,link)?.url).filter(Boolean))];return {...row,active:listingStatus(row.status)==='active',url:identities.length===1?identities[0]:null};});
    const hasMeaningfulCards = mapped.some((r) => Boolean(r.url || r.status));
    if (hasMeaningfulCards || this.platform.id !== 'facebook') return mapped;

    // Do not collapse different items with the same title. Read status from
    // the structured aria fields, not from arbitrary description text.
    const fallback=await page.evaluate(() => {
      const cards=[...document.querySelectorAll('[aria-label*="Anunciado no Marketplace"],[aria-label*="Em estoque"],[aria-label*="Vendido"],[aria-label*="Rascunho"],[aria-label*="Em análise"],[aria-label*="Reprovado"],[aria-label*="Pausado"]')];
      return cards.filter(card=>!cards.some(parent=>parent!==card&&parent.contains(card))).map(card=>{
        const aria=String(card.getAttribute('aria-label')||'');
        const fields=aria.split(',').map(x=>x.trim());
      return {title:fields[0],text:String(card.innerText||aria).trim(),statuses:fields.slice(1),links:[...card.querySelectorAll('a[href*="/marketplace/item/"]')].map(a=>a.href),visible:card.getClientRects().length>0};
      });
    });
    return fallback.map(({statuses,links,...card})=>{
      const states=[...new Set(statuses.map(listingStatus).filter(s=>s!=='unknown'))];
      const status=states.length===1?states[0]:'unknown';
      const identities=[...new Set(links.map(link=>listingIdentity(this.platform.id,link)?.url).filter(Boolean))];
      return {...card,status:status==='active'?'Em estoque':status==='sold'?'Vendido':status,active:status==='active',url:identities.length===1?identities[0]:null};
    });
  }

  async listListings({ page = null } = {}) {
    const policy=this.operationAuthorizationPolicy(this.platform.id,'listListings');
    if(!policy.allowed)throw new Error(policy.reason);
    if (!page) {
      throw new Error('Página do navegador é obrigatória para listar anúncios.');
    }
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }
    if(this.platform.id!=='lab'){
      const cards=await this.collectListingEvidence(page);
      return cards.filter(c=>c.url&&c.title).map(c=>({id:listingIdentity(this.platform.id,c.url).id,title:c.title,url:c.url,status:c.active?'active':/^(vendido|sold)$/i.test(c.status)?'sold':/^(pausado|paused|inativo)$/i.test(c.status)?'paused':'unknown',platform:this.platform.id}));
    }
    const items = page.locator(this.selectors.listingItem);
    const total = await items.count();
    const listings = [];
    for (let i = 0; i < total; i++) {
      const item = items.nth(i);
      const id =
        (await item.getAttribute?.('data-listing-id').catch(() => null)) ??
        (await item.getAttribute?.('data-ad-id').catch(() => null)) ??
        `item-${i + 1}`;
      const href = (await item.getAttribute?.('href').catch(() => null)) ?? page.url();
      const text = (await item.innerText?.().catch(() => '')) ?? '';
      const firstLine = String(text).split('\n')[0].trim();
      listings.push({
        id,
        title: firstLine,
        url: href,
        status: 'active',
        platform: this.platform.id,
      });
    }
    return listings;
  }

  /**
   * Edita um anúncio publicado na plataforma.
   */
  async editListing({
    page = null,
    listingId,
    patch = {},
    approved = this.policyConfig.approved,
    validatedAdapter = this.policyConfig.validatedAdapter,
    complianceApproved = this.policyConfig.complianceApproved,
    livePublishingEnabled = this.policyConfig.livePublishingEnabled,
    homologatedOperations = null,
    fallbackToAssisted = false,
  } = {}) {
    const platformPolicy=this.operationAuthorizationPolicy(this.platform.id,'editListing');
    if(!platformPolicy.allowed){
      if(fallbackToAssisted)return {status:'assisted_required',operation:'editListing',reason:platformPolicy.reason};
      throw new Error(platformPolicy.reason);
    }
    if (
      !this.isOperationHomologated('editListing', {
        approved,
        validatedAdapter,
        complianceApproved,
        livePublishingEnabled,
        homologatedOperations,
      })
    ) {
      if (fallbackToAssisted) {
        return {
          status: 'assisted_required',
          operation: 'editListing',
          reason: 'Edição não homologada na plataforma; redirecionado para modo assistido.',
        };
      }
      throw new Error('Edição real não homologada; ação bloqueada.');
    }
    if (!page) throw new Error('Página do navegador é obrigatória para editar anúncio.');
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }
    if (!listingId) throw new Error('listingId obrigatório para edição.');
    if (patch?.skill?.steps?.length) {
      const replayRes = await replaySteps(page, {
        platform: this.platform.id,
        steps: patch.skill.steps,
        params: patch.params ?? patch,
        engine: this.engine,
      });
      return {
        status: replayRes.status === 'replayed' ? 'updated' : replayRes.status,
        platform: this.platform.id,
        listingId,
        replay: replayRes,
      };
    }
    return {
      status: 'not_implemented',
      platform: this.platform.id,
      listingId,
      reason: 'Edição automática requer procedimento ensinado validado para esta plataforma.',
    };
  }

  /**
   * Alias de compatibilidade com a interface anterior.
   */
  async updateListing(opts = {}) {
    return this.editListing(opts);
  }

  /**
   * Atualiza disponibilidade do anúncio (`active`, `paused`, `sold`).
   */
  async updateAvailability({
    page = null,
    listingId,
    availability,
    approved = this.policyConfig.approved,
    validatedAdapter = this.policyConfig.validatedAdapter,
    complianceApproved = this.policyConfig.complianceApproved,
    livePublishingEnabled = this.policyConfig.livePublishingEnabled,
    homologatedOperations = null,
    fallbackToAssisted = false,
  } = {}) {
    const platformPolicy=this.operationAuthorizationPolicy(this.platform.id,'updateAvailability');
    if(!platformPolicy.allowed){
      if(fallbackToAssisted)return {status:'assisted_required',operation:'updateAvailability',reason:platformPolicy.reason};
      throw new Error(platformPolicy.reason);
    }
    if (!['active', 'paused', 'sold'].includes(availability)) {
      throw new Error(`Disponibilidade inválida: ${availability}`);
    }
    if (
      !this.isOperationHomologated('updateAvailability', {
        approved,
        validatedAdapter,
        complianceApproved,
        livePublishingEnabled,
        homologatedOperations,
      })
    ) {
      if (fallbackToAssisted) {
        return {
          status: 'assisted_required',
          operation: 'updateAvailability',
          reason: 'Alteração de disponibilidade não homologada; redirecionado para modo assistido.',
        };
      }
      throw new Error('Alteração de disponibilidade real não homologada; ação bloqueada.');
    }
    if (!page) throw new Error('Página do navegador é obrigatória.');
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }
    if (this.platform.id === 'lab' && listingId && /^[a-zA-Z0-9_-]+$/.test(String(listingId))) {
      const listing = page.locator(`[data-listing-id="${listingId}"]`);
      if (await listing.count() === 1) {
        const control = listing.locator(`button[data-set-availability="${availability}"]`);
        if (await control.count() === 1) {
          await control.click({timeout:10000});
          const verified = await listing.getAttribute('data-availability') === availability;
          return {status:verified?'availability_updated':'awaiting_verification',verified,listingId,availability,platform:'lab'};
        }
      }
    }
    if (arguments[0]?.skill?.steps?.length) {
      const replayRes = await replaySteps(page, {
        platform: this.platform.id,
        steps: arguments[0].skill.steps,
        params: { listingId, availability },
        engine: this.engine,
      });
      return {
        status: replayRes.status === 'replayed' ? 'availability_updated' : replayRes.status,
        platform: this.platform.id,
        listingId,
        availability,
        replay: replayRes,
      };
    }
    return {
      status: 'not_implemented',
      platform: this.platform.id,
      listingId,
      availability,
      reason: 'Alteração de disponibilidade automática requer procedimento ensinado ou ação assistida.',
    };
  }

  /**
   * Lê conversas da caixa de entrada da plataforma.
   */
  async readInbox({
    page = null,
    approved = this.policyConfig.approved,
    validatedAdapter = this.policyConfig.validatedAdapter,
    complianceApproved = this.policyConfig.complianceApproved,
    livePublishingEnabled = this.policyConfig.livePublishingEnabled,
    homologatedOperations = null,
    fallbackToAssisted = false,
  } = {}) {
    const platformPolicy=this.operationAuthorizationPolicy(this.platform.id,'readInbox');
    if(!platformPolicy.allowed){
      if(fallbackToAssisted)return {status:'assisted_required',operation:'readInbox',reason:platformPolicy.reason,threads:[]};
      throw new Error(platformPolicy.reason);
    }
    if (
      !this.isOperationHomologated('readInbox', {
        approved,
        validatedAdapter,
        complianceApproved,
        livePublishingEnabled,
        homologatedOperations,
      })
    ) {
      if (fallbackToAssisted) {
        return {
          status: 'assisted_required',
          operation: 'readInbox',
          reason: 'Leitura de inbox não homologada; redirecionado para modo assistido.',
          threads: [],
        };
      }
      throw new Error('Leitura de inbox não homologada; ação bloqueada.');
    }
    if (!page) throw new Error('Página do navegador é obrigatória para ler inbox.');
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }
    const threadsLoc = page.locator(this.selectors.inboxThread);
    const total = await threadsLoc.count();
    const threads = [];
    for (let i = 0; i < total; i++) {
      const text = (await threadsLoc.nth(i).innerText?.().catch(() => '')) ?? '';
      threads.push({ index: i, preview: String(text).trim().slice(0, 200) });
    }
    // Previews are not buyer messages. Do not present them as a synchronized inbox.
    if (this.platform.id !== 'lab') {
      return { platform:this.platform.id,status:'assisted_required',threads:[],
        reason:'Leitura de prévias disponível, mas identificação estável de mensagens e produtos ainda não homologada.' };
    }
    return { platform: this.platform.id, threads };
  }

  /**
   * Envia mensagem ao comprador com verificação pós-envio no DOM da conversa.
   */
  async sendMessage({
    page = null,
    threadId = null,
    text = '',
    approved = this.policyConfig.approved,
    validatedAdapter = this.policyConfig.validatedAdapter,
    complianceApproved = this.policyConfig.complianceApproved,
    livePublishingEnabled = this.policyConfig.livePublishingEnabled,
    homologatedOperations = null,
    fallbackToAssisted = false,
  } = {}) {
    const platformPolicy=this.operationAuthorizationPolicy(this.platform.id,'sendMessage');
    if(!platformPolicy.allowed){
      if(fallbackToAssisted)return {status:'assisted_required',operation:'sendMessage',reason:platformPolicy.reason};
      throw new Error(platformPolicy.reason);
    }
    if (
      !this.isOperationHomologated('sendMessage', {
        approved,
        validatedAdapter,
        complianceApproved,
        livePublishingEnabled,
        homologatedOperations,
      })
    ) {
      if (fallbackToAssisted) {
        return {
          status: 'assisted_required',
          operation: 'sendMessage',
          reason: 'Envio de mensagem não homologado; redirecionado para modo assistido.',
        };
      }
      throw new Error('Envio de mensagem não homologado; ação bloqueada.');
    }
    if (!page) throw new Error('Página do navegador é obrigatória para enviar mensagem.');
    if (!isAllowedUrl(this.platform.id, page.url())) {
      throw new Error('Janela fora do domínio permitido');
    }
    const cleanText = String(text ?? '').trim();
    if (!cleanText) throw new Error('Texto da mensagem não pode ser vazio.');

    const challenge = await detectSecurityChallenge(page);
    if (challenge.detected) {
      this.#recordBlock('sendMessage', challenge.reason, page.url());
      return { status: 'assisted_required', blocked: true, reason: challenge.reason };
    }

    const input = page.locator(this.selectors.messageInput);
    if ((await input.count()) < 1) {
      throw new Error('Campo de mensagem não localizado.');
    }
    await input.fill(cleanText, { timeout: 10000 });

    const sendBtn = page.locator(this.selectors.sendButton);
    if ((await sendBtn.count()) >= 1) {
      await sendBtn.click({ timeout: 10000 });
    }

    // Verificação pós-envio: confirma se a mensagem apareceu na conversa
    const msgsLoc = page.locator(this.selectors.messageItem);
    const msgCount = await msgsLoc.count();
    let confirmed = false;
    if (msgCount > 0) {
      const lastMsg = await msgsLoc.nth(msgCount - 1).innerText?.().catch(() => '');
      confirmed = String(lastMsg).includes(cleanText.slice(0, 40));
    }

    if (!confirmed) {
      return {
        status: 'awaiting_verification',
        reconciliationRequired: true,
        platform: this.platform.id,
        threadId,
        verified: false,
        reason: 'Mensagem submetida sem confirmação visual imediata na conversa; aguardando reconciliação.',
      };
    }

    return {
      status: 'sent',
      platform: this.platform.id,
      threadId,
      verified: true,
    };
  }

  #readStoreHomologatedOperations() {
    if (!this.store) return null;
    try {
      if (typeof this.store.getSetting === 'function') {
        const current=this.store.getSetting('homologation.platforms',{})?.[this.platform.id]?.homologatedOperations;
        if(Array.isArray(current))return current;
        const setting = this.store.getSetting('homologated_operations');
        if (setting && typeof setting === 'object' && setting[this.platform.id]) {
          return setting[this.platform.id];
        }
      }
      if (typeof this.store.getAccount === 'function') {
        const acc = this.store.getAccount(this.platform.id);
        if (acc?.homologatedOperations) return acc.homologatedOperations;
      }
    } catch {
      return null;
    }
    return null;
  }

  #isLiveAuthorized(overrides = {}) {
    if (this.platform.id === 'lab') return true;
    const livePublishingEnabled =
      overrides.livePublishingEnabled ?? this.policyConfig.livePublishingEnabled;
    if (!livePublishingEnabled) return false;
    return canCommitLiveAction({
      platform: this.platform.id,
      approved: overrides.approved ?? this.policyConfig.approved,
      validatedAdapter: overrides.validatedAdapter ?? this.policyConfig.validatedAdapter,
      complianceApproved: overrides.complianceApproved ?? this.policyConfig.complianceApproved,
    });
  }

  async #waitUntilAuthenticated(
    page,
    waitForAuth,
    timeoutMs = 180_000,
    finishLoginSignal = null,
    isWindowClosed = () => false
  ) {
    if (typeof waitForAuth === 'function') {
      return Boolean(await waitForAuth(page));
    }

    let finishTriggered = false;
    if (finishLoginSignal && typeof finishLoginSignal.then === 'function') {
      finishLoginSignal.then(() => {
        finishTriggered = true;
      }).catch(() => {});
    } else if (finishLoginSignal && typeof finishLoginSignal.addEventListener === 'function') {
      if (finishLoginSignal.aborted) finishTriggered = true;
      else finishLoginSignal.addEventListener('abort', () => { finishTriggered = true; }, { once: true });
    }

    const manualPromise = new Promise((resolve) => {
      this._resolveFinishLogin = () => {
        finishTriggered = true;
        resolve(true);
      };
    });

    const effectiveTimeout = Math.max(1000, Number(timeoutMs) || 180_000);
    const deadline = Date.now() + effectiveTimeout;
    while (Date.now() <= deadline) {
      if (isWindowClosed()) {
        this._resolveFinishLogin = null;
        return 'window_closed';
      }
      // Reconheça a recusa oficial antes de aceitar o sinal de fim do login.
      const openPages=page.context?.()?.pages?.() || [page];
      if(openPages.some(p=>{try{const u=new URL(p.url());return u.hostname==='accounts.google.com' && /\/signin\/rejected(?:\/|$)/.test(u.pathname);}catch{return false;}})){
        this._resolveFinishLogin=null;
        return 'identity_provider_rejected';
      }
      if (isAllowedUrl(this.platform.id, page.url()) && typeof page.getByText === 'function') {
        const denial = /houve um problema ao acessar sua conta|sorry, you have been blocked/i;
        if (await page.getByText(denial).count().catch(() => 0)) {
          this._resolveFinishLogin = null;
          return 'platform_access_denied';
        }
      }
      if (finishTriggered || (await this.#hasAuthIndicator(page))) {
        this._resolveFinishLogin = null;
        return true;
      }
      await Promise.race([
        new Promise((r) => setTimeout(r, 500)),
        manualPromise,
      ]);
    }
    this._resolveFinishLogin = null;
    return false;
  }

  async #hasAuthIndicator(page) {
    if (typeof page.locator !== 'function') return false;
    try {
      const url = typeof page.url === 'function' ? page.url() : '';
      if (!isAllowedUrl(this.platform.id,url)) return false;
      // Verificação negativa: URL de login nunca é considerada autenticada
      if (this.selectors.loginUrlPattern && this.selectors.loginUrlPattern.test(url)) {
        return false;
      }
      // Verificação negativa: presença de prompt de login/senha na página
      if (this.selectors.loginPrompt) {
        const loginLoc = page.locator(this.selectors.loginPrompt);
        if ((await loginLoc.count()) > 0) {
          return false;
        }
      }
      // Verificação positiva: indicador restrito de vendedor logado
      const loc = page.locator(this.selectors.authIndicator);
      return (await loc.count()) > 0;
    } catch {
      return false;
    }
  }

  async #saveEncryptedStorageState(targetPath, stateObj) {
    const encryptFn = this.security?.encryptSecret ?? this.security?.encrypt;
    if (typeof encryptFn !== 'function') {
      throw new Error('Helper de segurança DPAPI obrigatório para salvar sessão criptografada.');
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true, mode: 0o700 });
    const encrypted = await encryptFn.call(this.security, JSON.stringify(stateObj), { dataDir: this.dataDir });
    fs.writeFileSync(targetPath, encrypted, { mode: 0o600 });
    return targetPath;
  }

  async #loadEncryptedStorageState(targetPath) {
    const decryptFn = this.security?.decryptSecret ?? this.security?.decrypt;
    if (typeof decryptFn !== 'function') {
      throw new Error('Helper de segurança DPAPI obrigatório para ler sessão criptografada.');
    }
    const cipherText = fs.readFileSync(targetPath, 'utf8');
    const plain = await decryptFn.call(this.security, cipherText, { dataDir: this.dataDir });
    return JSON.parse(plain);
  }

  async #extractFacebookItemUrlFromMenu(page, title) {
    if (!title) return null;
    try {
      const moreBtn = page.locator(`[aria-label="Mais opções para ${String(title).replace(/"/g, '\\"')}"]`);
      if ((await moreBtn.count()) !== 1) return null;
      await moreBtn.scrollIntoViewIfNeeded().catch(() => {});
      await moreBtn.click({ timeout: 5000 });
      await page.waitForSelector('[role="menu"] a[href*="/marketplace/item/"], a[href*="/marketplace/item/"]', { timeout: 5000 }).catch(() => {});
      const href = await page.evaluate(() => {
        const link = document.querySelector('[role="menu"] a[href*="/marketplace/item/"], a[href*="/marketplace/item/"]');
        return link ? link.getAttribute('href') : null;
      });
      await page.keyboard?.press?.('Escape').catch(() => {});
      if (!href) return null;
      return href.startsWith('http') ? href : `https://www.facebook.com${href.startsWith('/') ? '' : '/'}${href}`;
    } catch {
      return null;
    }
  }

  async #verifyPublishedEvidence(page, draft,beforeCards=null) {
    const url = page.url();
    if (this.platform.id !== 'lab') {
      let expected=listingIdentity(this.platform.id,url);
      const screenshotPath=await this.engine.captureScreenshot(page,`${this.platform.id}-submitted`).catch(()=>null);
      if (!draft) return {verified:false,listingId:null,listingUrl:null,screenshotPath};
      let verifier;
      try {
        verifier=await page.context().newPage();
        await verifier.goto(this.platform.sellingUrl,{waitUntil:'domcontentloaded',timeout:30000});
        await verifier.waitForTimeout(2500);
        if ((await detectSecurityChallenge(verifier)).detected || !await this.#hasAuthIndicator(verifier)) {
          return {verified:false,listingId:expected?.id??null,listingUrl:expected?.url??null,screenshotPath};
        }
        const cards=await this.collectListingEvidence(verifier);
        if (!expected && this.platform.id === 'facebook' && Array.isArray(beforeCards)) {
          // Only resolve a menu on a single matching, newly observed card.
          // An old card with no ID prevents a reliable comparison.
          const matches=cards.filter(c=>cardMatchesProduct(c,draft));
          if(matches.length===1&&!matches[0].url&&!beforeCards.some(c=>cardMatchesProduct(c,draft))){
            const resolved=await this.#extractFacebookItemUrlFromMenu(verifier,matches[0].title);
            if(resolved)matches[0].url=resolved;
          }
        }
        const newlyObserved = inspectNewPublication({platform:this.platform.id,draft,beforeCards,afterCards:cards});
        if (!expected && newlyObserved) expected = { id:newlyObserved.id, url:newlyObserved.url };
        if (!expected) return {verified:false,listingId:null,listingUrl:null,screenshotPath,listingStatus:'unknown'};
        const result=inspectListingCard({platform:this.platform.id,expectedUrl:expected.url,title:draft.title,priceCents:draft.priceCents,cards});
        return {verified:result.verified,listingId:expected.id,listingUrl:expected.url,screenshotPath,listingStatus:result.status,
          newDraftVerified:result.status==='draft'&&newlyObserved?.status==='draft'&&newlyObserved.url===expected.url};
      } catch {
        return {verified:false,listingId:expected?.id??null,listingUrl:expected?.url??null,screenshotPath};
      } finally { await verifier?.close().catch(()=>{}); }
    }
    const match = url.match(this.selectors.publishedUrlPattern);
    let listingId = match ? match[1] : null;
    let listingUrl = match ? url : null;

    if (!listingId && this.platform.id === 'lab' && typeof page.locator === 'function') {
      const resultLoc = page.locator('#published-result');
      if ((await resultLoc.count()) > 0) {
        const txt = await resultLoc.innerText();
        if (String(txt).startsWith('ANÚNCIO SIMULADO CRIADO:')) {
          listingId = String(txt).replace('ANÚNCIO SIMULADO CRIADO:', '').trim() || 'lab-1';
          listingUrl = url;
        }
      }
    }

    const screenshotPath = await this.engine
      .captureScreenshot(page, `${this.platform.id}-published`)
      .catch(() => null);

    return {
      verified: Boolean(listingId),
      listingId,
      listingUrl,
      screenshotPath,
    };
  }

  #recordBlock(operation, reason, url) {
    this.recordedBlocks.push({
      platform: this.platform.id,
      operation,
      reason,
      url,
      at: new Date().toISOString(),
    });
  }
}

/**
 * Fábrica para instanciar adaptadores com dependências injetadas (engine, security, policyConfig).
 * @param {string} platformId
 * @param {object} [deps]
 */
export function createAdapter(platformId, deps = {}) {
  return new MarketplaceAdapter(platformId, deps);
}

export const olxAdapter = new MarketplaceAdapter('olx');
export const facebookAdapter = new MarketplaceAdapter('facebook');
export const labAdapter = new MarketplaceAdapter('lab');
