import { SessionLock, acquireSessionPage, closeInteractiveSession, runOwnedSession } from './session-runtime.js';
export { SessionLock };
import {OptionalObservers} from './optional-observers.js';
import {NativeFileDialog} from './native-file-dialog.js';
import {locateWithExtensionObserver} from './extension-observer.js';
import { locateWithFormObserver, verifyFieldIdentity } from './form-observer.js';
import { locateWithCdp } from './cdp-recovery.js';
import os from 'node:os';
import { RecoveryCoordinator } from './recovery-coordinator.js';
import { isAllowedUrl } from '../platforms/registry.js';
import fs from 'node:fs';
import path from 'node:path';
import { BrowserCapabilityManager, classifyBrowserFailure } from './browser-manager.js';
import {locateWithTestingLibrary} from './semantic-library.js';

/**
 * Capacidades reais do motor de automação híbrido.
 *
 * Avaliação arquitetural (Stagehand / Midscene vs camada nativa):
 * - Stagehand e Midscene acoplam chamadas de LLM/VLM em quase toda interação e exigem
 *   provedores externos específicos ou dependências pesadas no empacotamento Windows.
 * - A camada cooperativa nativa (Playwright determinístico -> Observação Semântica via
 *   Accessibility/ARIA -> Interpretação Visual seletiva via `aiRouter` + cache em `skills`)
 *   oferece latência zero no caminho feliz, funciona 100% offline em modo determinístico
 *   e é compatível com qualquer provedor do `aiRouter` (Ollama, LM Studio, OpenAI, Gemini, Anthropic).
 */
export const CAPABILITIES = Object.freeze({
  semantic: 'ready-playwright',
  semanticObservation: 'ready-accessibility-tree',
  cdpAccessibility: 'integrated-chromium-protocol',
  formObservation: 'integrated-shadow-dom-observer',
  visual: 'conditional-local-vision-model',
  reasoning: 'ready-ai-recovery-optional',
  tracing: 'ready-playwright-trace',
  extension: 'conditional-managed-chromium-observer',
  desktop: 'conditional-windows-verified-native-file-dialog',
  nativeFileChooser: 'integrated-browser-filechooser',
  stagehand: 'optional-lab-sdk',
  midscene: 'optional-lab-sdk',
  browseruse: 'optional-lab-sdk',
  skyvern: 'optional-lab-sdk',
  human: 'ready-manual-intervention',
});

export const PROBLEM_TYPES = Object.freeze({
  SELECTOR_CHANGED: 'selector_changed',
  DYNAMIC_FORM: 'dynamic_form',
  NAVIGATION_ERROR: 'navigation_error',
  AUTH_CHALLENGE: 'auth_challenge',
  MODAL_OBSTRUCTION: 'modal_obstruction',
});

/**
 * Seleciona o executor adequado para o estado atual do elemento/página.
 * @param {object} ctx
 */
export function chooseExecutor({
  domMatches = 0,
  visualAmbiguity = false,
  securityChallenge = false,
  nativeDialog = false,
  nativeDialogReady = false,
  visualReady = false,
} = {}) {
  if (securityChallenge) {
    return { executor: 'human', reason: 'Verificação de identidade/segurança' };
  }
  if (nativeDialog) {
    return { executor: 'desktop', reason: 'Diálogo de arquivos Windows com proprietário verificado', available: nativeDialogReady===true };
  }
  if (domMatches === 1) {
    return { executor: 'semantic', reason: 'Localizador único e confiável', available: true };
  }
  if (visualAmbiguity || domMatches !== 1) {
    return {
      executor: 'visual',
      reason: 'Recuperação visual requer modelo local configurado e disponível',
      available: visualReady === true,
    };
  }
  return { executor: 'human', reason: 'Sem executor seguro', available: true };
}

/**
 * Mutex por sessão de plataforma para garantir apenas um escritor ativo por vez.
 */
// SessionLock is implemented in session-runtime.js.

const CHALLENGE_PATTERNS = [
  /captcha/i,
  /recaptcha/i,
  /hcaptcha/i,
  /turnstile/i,
  /verifique que voc[eê] [eé] humano/i,
  /verify you are human/i,
  /autentica[cç][aã]o em duas etapas/i,
  /two-factor/i,
  /2fa/i,
  /c[oó]digo de verifica[cç][aã]o/i,
  /conta temporariamente bloqueada/i,
  /checkpoint/i,
];

/**
 * Detecta desafios de segurança (CAPTCHA, 2FA, bloqueio de plataforma) na página.
 * Nunca tenta contornar — apenas sinaliza para transição ao modo assistido.
 * @param {import('playwright').Page} page
 */
export async function detectSecurityChallenge(page) {
  if (!page) return { detected: false };
  const url = typeof page.url === 'function' ? page.url() : '';
  if (/checkpoint|captcha|challenge|two_step|2fa/i.test(url)) {
    return { detected: true, type: PROBLEM_TYPES.AUTH_CHALLENGE, reason: `Desafio de segurança na URL: ${url}` };
  }
  try {
    if (typeof page.locator === 'function') {
      const challengeLoc = page.locator(
        'iframe[src*="captcha" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], [data-testid*="captcha" i]'
      );
      if (challengeLoc && typeof challengeLoc.count === 'function' && (await challengeLoc.count()) > 0) {
        return { detected: true, type: PROBLEM_TYPES.AUTH_CHALLENGE, reason: 'Elemento CAPTCHA detectado na página' };
      }
    }
    if (typeof page.title === 'function') {
      const title = await page.title();
      if (CHALLENGE_PATTERNS.some((rx) => rx.test(title))) {
        return { detected: true, type: PROBLEM_TYPES.AUTH_CHALLENGE, reason: `Verificação de segurança detectada no título: ${title}` };
      }
    }
    if (typeof page.locator === 'function') {
      const body = page.locator('body');
      if (body && typeof body.innerText === 'function') {
        const snippet = String(await body.innerText()).slice(0, 2000);
        const matched = CHALLENGE_PATTERNS.find((rx) => rx.test(snippet));
        if (matched) {
          return { detected: true, type: PROBLEM_TYPES.AUTH_CHALLENGE, reason: 'Verificação humana / 2FA detectada no conteúdo da página' };
        }
      }
    }
  } catch {
    // Falha de leitura de DOM não deve mascarar fluxo normal
  }
  return { detected: false };
}

/**
 * Constrói candidatos de localizador Playwright a partir de um descritor de passo.
 * @param {import('playwright').Page} page
 * @param {object} descriptor
 */
export function buildLocatorCandidates(page, descriptor = {}) {
  const candidates = [];
  if (descriptor.testId && typeof page.getByTestId === 'function') {
    candidates.push({ kind: 'testId', locator: page.getByTestId(descriptor.testId) });
  }
  if (descriptor.role && descriptor.name && typeof page.getByRole === 'function') {
    candidates.push({
      kind: 'role',
      locator: page.getByRole(descriptor.role, { name: descriptor.name, exact: true }),
    });
  }
  if (descriptor.label && typeof page.getByLabel === 'function') {
    candidates.push({
      kind: 'label',
      locator: page.getByLabel(descriptor.label, { exact: true }),
    });
  }
  if (descriptor.placeholder && typeof page.getByPlaceholder === 'function') {
    candidates.push({
      kind: 'placeholder',
      locator: page.getByPlaceholder(descriptor.placeholder, { exact: true }),
    });
  }
  if (descriptor.css && typeof page.locator === 'function') {
    candidates.push({ kind: 'css', locator: page.locator(descriptor.css) });
  }
  return candidates;
}

/**
 * Motor de automação híbrido cooperativo:
 * 1) Playwright determinístico primeiro
 * 2) Observação semântica (árvore de acessibilidade + ARIA/label/placeholder) se o seletor falhar
 * 3) Interpretação visual (screenshot + `aiRouter`) somente quando a observação semântica falhar
 * 4) Roteamento explícito por tipo de problema (`selector_changed`, `dynamic_form`,
 *    `navigation_error`, `auth_challenge`, `modal_obstruction`)
 * 5) `SessionLock` exclusivo, `context.tracing`, screenshots e cache de seletores curados.
 */
export class HybridAutomationEngine {
  constructor({
    config = {},
    aiRouter = null,
    evidenceDir = null,
    browserLoader = null,
    browserManager = null,
    dnsLookup = null,
    lock = null,
    store = null,
  } = {}) {
    this.config = config;
    this.aiRouter = aiRouter;
    this.dataDir = config.dataDir ?? path.resolve('./data');
    this.evidenceDir = evidenceDir ?? path.join(this.dataDir, 'evidence');
    this.browserLoader = browserLoader;
    this.browserManager =
      browserManager ??
      new BrowserCapabilityManager({ dataDir: this.dataDir, browserLoader, dnsLookup, extensionObserverEnabled:config.extensionObserverEnabled===true });
    this.lock = lock ?? new SessionLock();
    this.activePageLeases = new Map();
    this.nativeFileDialog=new NativeFileDialog({dataDir:this.dataDir});
    const runtimeOwned=()=>typeof aiRouter?.isManagedRuntimeOwned==='function'?aiRouter.isManagedRuntimeOwned():aiRouter?.managedRuntime?.status?.()?.owned===true;
    this.optionalObservers=new OptionalObservers({dataDir:this.dataDir,enabled:config.externalObserversEnabled===true,registry:aiRouter?.registry,runtimeOwned,secureRuntimeTransport:false,inventory:async()=>aiRouter?.modelProvisioner?.endpoint?.()==='http://127.0.0.1:11434/v1'&&await runtimeOwned()===true?aiRouter.modelProvisioner.inventory():null});
    this.openInteractiveSessions = new Map();
    this.lastChannelUsed = null;
    this.launchingPlatforms = new Set();
    this.recoveryCoordinator = new RecoveryCoordinator({load:()=>store?.getSetting('automation.recovery.metrics.v1',[])??[],save:rows=>store?.setSetting('automation.recovery.metrics.v1',rows)});
    const ramGb = Number(config.ramGb ?? config.hardwareProfile?.ramGb ?? os.totalmem()/1024**3);
    this.lowMemoryProfile = ramGb <= 8;
    this.hardwareProfile = {
      ramGb,
      lowMemoryProfile: this.lowMemoryProfile,
      maxConcurrentBrowsers: this.lowMemoryProfile ? 1 : 2,
      saveTraceOnSuccess: false,
    };
  }

  async loadPlaywright() {
    return this.browserManager.loadPlaywright();
  }

  ensureEvidenceDir() {
    fs.mkdirSync(this.evidenceDir, { recursive: true, mode: 0o700 });
    return this.evidenceDir;
  }

  /**
   * Abre contexto persistente tentando Chrome do sistema, depois Edge, e por fim Chromium embutido.
   */
  async launchPersistentContext(platform, options = {}) {
    if (this.launchingPlatforms.has(platform) || this.browserManager.activeBrowsers?.has(platform)) throw new Error('Já existe um navegador ativo para a conta/plataforma: ' + platform);
    const capacity=os.freemem()<2500*1024**2?1:this.hardwareProfile.maxConcurrentBrowsers;
    if ((this.browserManager.activeBrowsers?.size ?? 0) + this.launchingPlatforms.size >= capacity) throw new Error('Limite de navegadores atingido; aguarde a sessão ativa.');
    this.launchingPlatforms.add(platform);
    try {
      const res = await this.browserManager.launchPersistentContext(platform, options);
      this.lastChannelUsed = res.channel;
      return res;
    } finally { this.launchingPlatforms.delete(platform); }
  }

  /**
   * Fecha uma sessão interativa mantida aberta para retry de login.
   */
  async closeSession(platform) { return closeInteractiveSession(this,platform); }

  async acquirePageLease(platform,context,options={}) { return acquireSessionPage(this,platform,context,options); }

  getRuntimeStatus(){
    return {hardware:{...this.hardwareProfile,freeMemoryMb:Math.floor(os.freemem()/1048576)},activeBrowsers:this.browserManager.activeBrowsers?.size??0,launching:this.launchingPlatforms.size,activeLeases:[...this.activePageLeases.values()].map(({platform,owner,acquiredAt,contextClosed})=>({platform,owner,acquiredAt,contextClosed})),lastChannel:this.lastChannelUsed,optionalObservers:this.optionalObservers.status(),recovery:this.recoveryCoordinator.snapshot()};
  }

  async selectNativePhotos(page,platform,photos){
    if(!['lab','olx','facebook'].includes(platform)||(platform!=='lab'&&this.config.nativeFileDialogEnabled!==true))return false;
    const lease=this.getActiveLease(platform);
    if(!lease||lease.page!==page||lease.contextClosed||!this.lock.busy(platform)||!isAllowedUrl(platform,page.url())||(await detectSecurityChallenge(page)).detected)return false;
    const pages=page.context?.().pages?.()||[];if(pages.length!==1||pages[0]!==page)return false;
    const selected=await this.nativeFileDialog.select({browser:this.browserManager.activeBrowsers?.get(platform),photos,useFlaUi:platform==='lab'&&this.config.flauiEnabled===true});
    return selected&&this.nativeFileDialog.lastExecutor ? {executor:this.nativeFileDialog.lastExecutor} : false;
  }

  getActiveLease(platform) {
    return this.activePageLeases.get(platform) ?? null;
  }

  async captureScreenshot(page, prefix = 'evidence') {
    if (!page || typeof page.screenshot !== 'function') return null;
    this.ensureEvidenceDir();
    const stamp = Date.now();
    const filePath = path.join(this.evidenceDir, `${prefix}-${stamp}.png`);
    await page.screenshot({ path: filePath, fullPage: false });
    return filePath;
  }

  /**
   * Executa tarefa com sessão exclusiva, `context.tracing` e captura de evidências em caso de falha.
   */
  async withSession(platform,taskFn,options={}) {
    return runOwnedSession(this,platform,taskFn,options,classifyBrowserFailure);
  }

  /**
   * Classifica o tipo de problema quando a execução determinística encontra obstáculo.
   */
  async classifyProblem(page, { expectedUrl = null, error = null } = {}) {
    const challenge = await detectSecurityChallenge(page);
    if (challenge.detected) {
      return { type: PROBLEM_TYPES.AUTH_CHALLENGE, reason: challenge.reason };
    }

    const currentUrl = typeof page?.url === 'function' ? page.url() : '';
    if (expectedUrl && currentUrl) {
      try {
        const cur = new URL(currentUrl);
        const exp = new URL(expectedUrl);
        if (cur.origin !== exp.origin || cur.pathname !== exp.pathname) {
          return {
            type: PROBLEM_TYPES.NAVIGATION_ERROR,
            reason: `URL inesperada: ${currentUrl} (esperado ${expectedUrl})`,
          };
        }
      } catch {
        if (currentUrl !== expectedUrl) {
          return {
            type: PROBLEM_TYPES.NAVIGATION_ERROR,
            reason: `URL inesperada: ${currentUrl} (esperado ${expectedUrl})`,
          };
        }
      }
    }

    if (error && /navigation|net::err|timeout/i.test(String(error.message ?? error))) {
      return { type: PROBLEM_TYPES.NAVIGATION_ERROR, reason: String(error.message ?? error) };
    }

    if (typeof page?.locator === 'function') {
      try {
        const modal = page.locator(
          '[role="dialog"]:visible, [aria-modal="true"]:visible, .cookie-banner:visible'
        );
        if (modal && typeof modal.count === 'function' && (await modal.count()) > 0) {
          return {
            type: PROBLEM_TYPES.MODAL_OBSTRUCTION,
            reason: 'Modal ou banner bloqueando a interface',
          };
        }
      } catch {
        // Ignora se mock não suportar :visible
      }
    }

    return { type: PROBLEM_TYPES.SELECTOR_CHANGED, reason: 'Seletor determinístico não encontrado' };
  }

  /**
   * Tenta remover obstrução de modal seguro (cookies/avisos) sem tocar em diálogos de auth/pagamento.
   */
  async dismissSafeModal(page) {
    if (typeof page?.locator !== 'function') return false;
    try {
      const dismissBtn = page.locator(
        '[role="dialog"] button[aria-label*="fechar" i], [role="dialog"] button[aria-label*="close" i], [aria-modal="true"] button:has-text("Fechar")'
      );
      if (dismissBtn && typeof dismissBtn.count === 'function' && (await dismissBtn.count()) === 1) {
        await dismissBtn.click({ timeout: 3000 });
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  /**
   * Recupera erro de navegação retornando à URL esperada.
   */
  async recoverNavigation(page, expectedUrl) {
    if (!page || typeof page.goto !== 'function' || !expectedUrl) return false;
    await page.goto(expectedUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    return true;
  }

  /**
   * Resolve localizador de forma cooperativa em 3 camadas:
   * 1. Determinística (`healedSelector` em cache -> `testId` -> `role+name` -> `label` -> `placeholder` -> `css`)
   * 2. Observação semântica (árvore de acessibilidade / atributos ARIA/label/placeholder no DOM vivo)
   * 3. Interpretação visual (screenshot + `aiRouter`) somente quando semântica falha
   */
  async resolveWithRecovery(
    page,
    step,
    { platform = 'unknown', expectedUrl = null, onSkillHealed = null } = {}
  ) {
    // Verificar domínio e desafios antes de qualquer localizador.
    if (['olx','facebook','lab'].includes(platform) && typeof page?.url==='function' && !isAllowedUrl(platform,page.url()))
      throw new Error('Navegação fora do domínio permitido');
    const security = await detectSecurityChallenge(page);
    if (security.detected) {
      const error = new Error(security.reason);
      error.code = 'SECURITY_CHALLENGE';
      error.problemType = PROBLEM_TYPES.AUTH_CHALLENGE;
      throw error;
    }
    // Camada 1A: Seletor curado em cache
    if (step.healedSelector && !step.critical) {
      for (const { locator } of buildLocatorCandidates(page, step.healedSelector)) {
        if ((await locator.count()) === 1 && await verifyFieldIdentity(locator,step)) {
          return { locator, usedAi: false, healed: false, source: 'cached_healed', tier: 'deterministic' };
        }
      }
    }

    // Camada 1B: Seletores determinísticos originais
    for (const { kind, locator } of buildLocatorCandidates(page, step.selector ?? {})) {
      if ((await locator.count()) === 1 && await verifyFieldIdentity(locator,step)) {
        return { locator, usedAi: false, healed: false, source: kind, tier: 'deterministic' };
      }
    }

    // Roteamento por tipo de problema
    const problem = await this.classifyProblem(page, { expectedUrl });
    if (problem.type === PROBLEM_TYPES.AUTH_CHALLENGE) {
      const err = new Error(problem.reason);
      err.code = 'SECURITY_CHALLENGE';
      err.problemType = PROBLEM_TYPES.AUTH_CHALLENGE;
      throw err;
    }

    if (!step.critical && problem.type === PROBLEM_TYPES.MODAL_OBSTRUCTION) {
      const dismissed = await this.dismissSafeModal(page);
      if (dismissed) {
        for (const { kind, locator } of buildLocatorCandidates(page, step.selector ?? {})) {
          if ((await locator.count()) === 1 && await verifyFieldIdentity(locator,step)) {
            return { locator, usedAi: false, healed: false, source: kind, tier: 'modal_recovered' };
          }
        }
      }
    }

    if (!step.critical && problem.type === PROBLEM_TYPES.NAVIGATION_ERROR && expectedUrl) {
      if (['olx','facebook','lab'].includes(platform) && !isAllowedUrl(platform,expectedUrl)) throw new Error('Destino de recuperação fora do domínio permitido');
      await this.recoverNavigation(page, expectedUrl);
      if (['olx','facebook','lab'].includes(platform) && !isAllowedUrl(platform,page.url())) throw new Error('Redirecionamento fora do domínio permitido');
      for (const { kind, locator } of buildLocatorCandidates(page, step.selector ?? {})) {
        if ((await locator.count()) === 1 && await verifyFieldIdentity(locator,step)) {
          return { locator, usedAi: false, healed: false, source: kind, tier: 'navigation_recovered' };
        }
      }
    }

    // Camada 2: Observação semântica (sem chamar IA) usando árvore/atributos do DOM vivo
    // Critical actions may use reviewed exact selectors, not inferred targets.
    if (step.critical) throw new Error('Elemento crítico não localizado com segurança; revisão necessária.');
    const guard=async()=>{
      if(['olx','facebook','lab'].includes(platform)&&typeof page?.url==='function'&&!isAllowedUrl(platform,page.url()))throw Object.assign(Error('Navegação fora do domínio permitido'),{code:'PERMISSION_DENIED'});
      const check=await detectSecurityChallenge(page);
      if(check.detected)throw Object.assign(Error(check.reason),{code:'SECURITY_CHALLENGE',problemType:PROBLEM_TYPES.AUTH_CHALLENGE});
    };
    const verified=async task=>{const candidate=await task();return candidate&&await verifyFieldIdentity(candidate.locator,step)?candidate:null;};
    const semanticMatch = await this.recoveryCoordinator.resolve([
      {id:'playwright-accessibility',tier:1,resolve:()=>verified(()=>this.#semanticObserveLocator(page,step))},
      {id:'testing-library-dom',tier:1,resolve:()=>verified(()=>locateWithTestingLibrary(page,step,platform))},
      {id:'chromium-cdp',tier:1,resolve:()=>verified(()=>locateWithCdp(page,step))},
      {id:'extension-observer',tier:1,eligible:()=>this.browserManager.activeBrowsers?.get(platform)?.extensionObserverRequested===true,resolve:()=>verified(()=>locateWithExtensionObserver(page,step))},
      {id:'bounded-form-observer',tier:1,resolve:()=>verified(()=>locateWithFormObserver(page,step))},
    ],{platform,kind:step.kind,beforeAttempt:guard});
    if (semanticMatch) {
      await guard();
      step.healedSelector = semanticMatch.descriptor;
      if (typeof onSkillHealed === 'function') {
        await onSkillHealed(step, semanticMatch.descriptor);
      }
      return {
        locator: semanticMatch.locator,
        usedAi: false,
        healed: true,
        source: semanticMatch.source || 'semantic_observation',
        tier: 'semantic',
        problemType: problem.type,
      };
    }

    // Camada 3: Interpretação visual seletiva via `aiRouter` (somente se semântica falhar)
    if (step.critical || !['fill','select','upload'].includes(step.kind) || !this.aiRouter || typeof this.aiRouter.suggestSelector !== 'function') {
      const d = step.selector ?? {};
      throw new Error(
        `Elemento não localizado com segurança (${problem.type}): ${d.label || d.name || d.css || 'desconhecido'}`
      );
    }

    const visualMatch=await this.recoveryCoordinator.resolve([...['stagehand','midscene','browseruse','skyvern'].map(id=>({id,tier:2,timeoutMs:21000,eligible:()=>this.optionalObservers.eligible(id,platform,step),resolve:({signal})=>verified(()=>this.optionalObservers.locate(id,page,step,platform,{signal}))})),{id:'local-vision',tier:2,timeoutMs:16000,resolve:async({signal})=>{
      const snapshot=await this.#captureAccessibilitySnapshot(page);
      const screenshotBuf=typeof page.screenshot==='function'?await page.screenshot({fullPage:false}).catch(()=>null):null;
      if(signal.aborted)return null;
      const suggestion=await this.aiRouter.suggestSelector({signal,platform,problemType:problem.type,step,snapshot,screenshotBase64:screenshotBuf?Buffer.from(screenshotBuf).toString('base64'):null,url:typeof page.url==='function'?page.url():''});
      if(signal.aborted)return null;
      const descriptor=suggestion?.selector??suggestion;
      if(!descriptor||typeof descriptor!=='object')return null;
      for(const {locator} of buildLocatorCandidates(page,descriptor))if(await locator.count()===1&&await verifyFieldIdentity(locator,step))return {locator,descriptor};
      return null;
    }}],{platform,kind:step.kind,beforeAttempt:guard,budgetMs:this.config.externalObserversEnabled===true&&platform==='lab'?45000:18000});
    if(!visualMatch)throw new Error('Elemento não localizado com segurança após recuperação visual.');
    await guard();
    step.healedSelector=visualMatch.descriptor;
    if(typeof onSkillHealed==='function')await onSkillHealed(step,visualMatch.descriptor);
    return {locator:visualMatch.locator,usedAi:true,healed:true,source:visualMatch.source||'ai_visual_healed',tier:'visual',problemType:problem.type};
  }

  /**
   * Observação semântica no DOM vivo (formulários dinâmicos / seletores alterados)
   * procurando correspondência única por label/placeholder/role+name sem custo de IA.
   */
  async #semanticObserveLocator(page, step) {
    const d = step.selector ?? {};
    const hints = [d.label, d.name, d.placeholder, step.input].filter(Boolean);
    if (!hints.length) return null;

    // Tenta correspondência não-exata (case-insensitive / substring) em helpers semânticos do Playwright
    for (const hint of hints) {
      if (d.role && typeof page.getByRole === 'function') {
        const loc = page.getByRole(d.role, { name: hint, exact: false });
        if ((await loc.count().catch(() => 0)) === 1) {
          return { locator: loc, descriptor: { role: d.role, name: hint } };
        }
      }
      if (typeof page.getByLabel === 'function') {
        const loc = page.getByLabel(hint, { exact: false });
        if ((await loc.count().catch(() => 0)) === 1) {
          return { locator: loc, descriptor: { label: hint } };
        }
      }
      if (typeof page.getByPlaceholder === 'function') {
        const loc = page.getByPlaceholder(hint, { exact: false });
        if ((await loc.count().catch(() => 0)) === 1) {
          return { locator: loc, descriptor: { placeholder: hint } };
        }
      }
    }

    // Fallback via evaluate em página real (formulários dinâmicos com atributos alterados)
    if (typeof page.evaluate === 'function') {
      const token = String(d.label || d.name || d.placeholder || step.input || '')
        .toLowerCase()
        .trim();
      if (!token) return null;
      const foundCss = await page
        .evaluate((targetToken) => {
          const els = [...document.querySelectorAll('input, textarea, select, button, [role="button"]')];
          const matches = els.filter((el) => {
            if (el.type === 'password' || el.type === 'hidden') return false;
            const text = [
              el.getAttribute('aria-label'),
              el.getAttribute('placeholder'),
              el.getAttribute('name'),
              el.id,
              el.labels?.[0]?.textContent,
              el.textContent,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return text.includes(targetToken);
          });
          if (matches.length !== 1) return null;
          const el = matches[0];
          if (el.id) return '#' + CSS.escape(el.id);
          if (el.getAttribute('data-testid')) return `[data-testid="${el.getAttribute('data-testid')}"]`;
          if (el.getAttribute('name')) return `${el.tagName.toLowerCase()}[name="${el.getAttribute('name')}"]`;
          return null;
        }, token)
        .catch(() => null);

      if (foundCss && typeof page.locator === 'function') {
        const loc = page.locator(foundCss);
        if ((await loc.count().catch(() => 0)) === 1) {
          return { locator: loc, descriptor: { css: foundCss } };
        }
      }
    }

    return null;
  }

  async #captureAccessibilitySnapshot(page) {
    try {
      if (page.accessibility && typeof page.accessibility.snapshot === 'function') {
        return await page.accessibility.snapshot();
      }
      if (typeof page.locator === 'function') {
        const body = page.locator('body');
        if (body && typeof body.ariaSnapshot === 'function') {
          return await body.ariaSnapshot();
        }
      }
    } catch {
      return null;
    }
    return null;
  }
}
