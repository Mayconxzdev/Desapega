import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import {detectInstalledBrowsers} from '../diagnostics.js';

export const FAILURE_REASONS = Object.freeze({
  BROWSER_LAUNCH_FAILED: 'browser_launch_failed',
  DNS_ERROR: 'dns_error',
  NOT_LOGGED_IN: 'not_logged_in',
  UI_CHANGED: 'ui_changed',
  PERMISSION_DENIED: 'permission_denied',
  PLATFORM_BLOCK: 'platform_block',
});

/**
 * Classifica um erro de automação/navegador em categorias padronizadas.
 * Nunca mascara bloqueios anti-bot (`platform_block`) ou erros de DNS (`dns_error`).
 * @param {unknown} err
 */
export function classifyBrowserFailure(err) {
  const msg = String(err?.message ?? err ?? '');
  const code = String(err?.code ?? '');

  if (code === 'SECURITY_CHALLENGE' || /captcha|checkpoint|2fa|two.?factor|verify you are human/i.test(msg)) {
    return {
      code: FAILURE_REASONS.PLATFORM_BLOCK,
      recoverable: false,
      messagePtBr: 'Plataforma exibiu verificação de segurança (CAPTCHA/2FA). É necessário concluir manualmente.',
    };
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED/i.test(msg + ' ' + code)) {
    return {
      code: FAILURE_REASONS.DNS_ERROR,
      recoverable: true,
      messagePtBr: 'Falha de rede ou DNS local ao resolver o endereço da plataforma (impedimento externo de rede).',
    };
  }
  if (/EACCES|EPERM|permission denied|access is denied/i.test(msg + ' ' + code)) {
    return {
      code: FAILURE_REASONS.PERMISSION_DENIED,
      recoverable: false,
      messagePtBr: 'Permissão negada ao acessar perfil ou diretório do navegador.',
    };
  }
  if (/not_logged_in|session_expired|login/i.test(msg + ' ' + code)) {
    return {
      code: FAILURE_REASONS.NOT_LOGGED_IN,
      recoverable: true,
      messagePtBr: 'Conta não autenticada na plataforma.',
    };
  }
  if (/Elemento não localizado|selector_changed|ui_changed/i.test(msg + ' ' + code)) {
    return {
      code: FAILURE_REASONS.UI_CHANGED,
      recoverable: true,
      messagePtBr: 'Interface da plataforma mudou e o seletor não foi encontrado.',
    };
  }
  return {
    code: FAILURE_REASONS.BROWSER_LAUNCH_FAILED,
    recoverable: true,
    messagePtBr: `Falha ao iniciar ou operar o navegador: ${msg || 'erro desconhecido'}`,
  };
}

/**
 * Gerenciador de capacidades e ciclo de vida de navegadores.
 * Descobre, testa, classifica e seleciona executores compatíveis (`chrome`, `msedge`, `chromium`),
 * mantendo cadeia de fallback (navegador já validado -> próximo compatível -> Playwright Chromium)
 * sem nunca abrir dois navegadores simultâneos para a mesma conta nem trocar navegador para burlar bloqueios.
 */
export class BrowserCapabilityManager {
  /**
   * @param {object} [opts]
   * @param {string} [opts.dataDir]
   * @param {Function} [opts.browserLoader]
   * @param {Function} [opts.dnsLookup]
   */
  constructor({ dataDir = path.resolve('./data'), browserLoader = null, dnsLookup = null } = {}) {
    this.dataDir = dataDir;
    this.browserLoader = browserLoader;
    this.dnsLookup = dnsLookup ?? ((host) => dns.lookup(host));
    this.validatedChannel = null;
    this.activeBrowsers = new Map();
    this.lastDiscovery = null;
    this.fencingCounter = 0;
  }

  async loadPlaywright() {
    if (this.browserLoader) return this.browserLoader();
    try {
      return await import('playwright');
    } catch {
      throw new Error(
        'Playwright ainda não instalado. Execute: npm install playwright && npx playwright install chromium'
      );
    }
  }

  /**
   * Retorna a cadeia ordenada de canais: navegador validado anteriormente primeiro,
   * seguido pelos demais compatíveis e, por fim, Chromium embutido (`null`).
   */
  getFallbackChain(preferredChannels = ['chrome', 'msedge', null]) {
    const base = [...preferredChannels];
    if (this.validatedChannel !== null && this.validatedChannel !== undefined) {
      const val = this.validatedChannel === 'chromium' ? null : this.validatedChannel;
      const filtered = base.filter((c) => c !== val);
      return [val, ...filtered];
    }
    return base;
  }

  /**
   * Pré-checagem de DNS antes de `page.goto()` para diagnosticar falhas locais de resolução
   * (ex.: `127.0.0.1` NXDOMAIN em `www.facebook.com`).
   * @param {string} targetUrl
   */
  async checkDns(targetUrl) {
    let hostname;
    try {
      hostname = new URL(targetUrl).hostname;
    } catch {
      return { ok: false, code: FAILURE_REASONS.DNS_ERROR, reason: `URL inválida: ${targetUrl}` };
    }
    if (hostname === '127.0.0.1' || hostname === 'localhost') {
      return { ok: true, hostname, address: hostname };
    }
    try {
      const res = await this.dnsLookup(hostname);
      return { ok: true, hostname, address: res?.address ?? null };
    } catch (err) {
      return {
        ok: false,
        hostname,
        code: FAILURE_REASONS.DNS_ERROR,
        reason: `DNS local/rede não resolveu ${hostname} (${err?.code || err?.message || 'NXDOMAIN'}) — impedimento externo de rede.`,
      };
    }
  }

  /**
   * Descobre quais canais de navegador estão disponíveis no sistema.
   */
  async discoverCapabilities() {
    const channels = [
      { id: 'chrome', label: 'Google Chrome', channel: 'chrome' },
      { id: 'msedge', label: 'Microsoft Edge', channel: 'msedge' },
      { id: 'brave', label: 'Brave', channel: null },
      { id: 'opera', label: 'Opera', channel: null },
      { id: 'vivaldi', label: 'Vivaldi', channel: null },
      { id: 'chromium', label: 'Playwright Chromium', channel: null },
    ];
    const results = [];
    const installed=detectInstalledBrowsers();
    for (const item of channels) {
      const exePath=item.id==='chromium' ? installed.details.playwrightChromium.path : installed[item.id==='msedge'?'edge':item.id];
      results.push({
        id: item.id,
        label: item.label,
        executablePath: exePath,
        detectedOnDisk: Boolean(exePath),
      });
    }
    this.lastDiscovery = {
      discoveredAt: new Date().toISOString(),
      browsers: results,
      capabilities: {
        persistentContext: true,
        domAndAccessibility: true,
        visualAiOptional: true,
        evidenceCapture: true,
      },
    };
    return this.lastDiscovery;
  }

  /**
   * Garante que nunca seja usado o diretório pessoal padrão do Chrome/Edge (Chrome 136+ bloqueia CDP).
   * @param {string} profileDir
   */
  assertIsolatedProfileDir(profileDir) {
    const normalized = path.resolve(profileDir).toLowerCase();
    const portable=String(profileDir).replaceAll('\\','/').toLowerCase();
    if(/bravesoftware\/brave-browser\/user data|microsoft\/edge\/user data|vivaldi\/user data|opera software\/|mozilla\/firefox\/profiles/.test(portable)) throw new Error('Proibido anexar ao perfil pessoal; use perfil dedicado por plataforma.');
    if (
      normalized.includes('\\google\\chrome\\user data') ||
      normalized.includes('/google/chrome/user data') ||
      normalized.includes('\\microsoft\\edge\\user data')
    ) {
      throw new Error(
        'Proibido anexar ao perfil pessoal padrão do Chrome/Edge; use perfil dedicado por plataforma.'
      );
    }
  }

  /**
   * Adquire lockfile durável no diretório do perfil com token de cercamento (fencing token).
   * @param {string} platform
   * @param {string} profileDir
   */
  acquireProfileLock(platform, profileDir) {
    const lockPath = path.join(profileDir, '.desapega.lock');
    const claim = lockPath + '.reclaim';
    const fencingToken = randomInt(1, 2 ** 47 - 1);
    const data = JSON.stringify({ platform, pid: process.pid, fencingToken, acquiredAt: new Date().toISOString() });
    const create = () => {
      fs.writeFileSync(lockPath, data, { mode: 0o600, flag: 'wx' });
      return { lockPath, fencingToken };
    };
    try { return create(); } catch (err) { if (err.code !== 'EEXIST') throw err; }
    // Only one contender may reclaim a dead process's lock; ambiguous locks fail closed.
    let fd;
    try { fd = fs.openSync(claim, 'wx', 0o600); }
    catch (err) { if (err.code !== 'EEXIST') throw err; throw new Error('Perfil bloqueado: recuperação concorrente.'); }
    try {
      let existing;
      try { existing = JSON.parse(fs.readFileSync(lockPath, 'utf8')); }
      catch (err) {
        if (err.code === 'ENOENT') return create();
        throw new Error('Perfil bloqueado: lock ilegível; verifique processos ativos antes de reparar.');
      }
      if (!Number.isSafeInteger(existing.pid) || existing.pid <= 0 || !existing.fencingToken)
        throw new Error('Perfil bloqueado: lock inválido.');
      try { process.kill(existing.pid, 0); }
      catch (err) {
        if (err.code === 'ESRCH') {
          fs.unlinkSync(lockPath);
          return create();
        }
        throw new Error('Perfil bloqueado: não foi possível confirmar encerramento do processo.');
      }
      throw new Error('Perfil bloqueado por outro processo ativo (PID ' + existing.pid + ').');
    } finally {
      fs.closeSync(fd);
      fs.unlinkSync(claim);
    }
  }

  releaseProfileLock(profileDir, fencingToken = null) {
    const lockPath = path.join(profileDir, '.desapega.lock');
    if (!fs.existsSync(lockPath)) return false;
    try {
      if (fencingToken !== null) {
        const current = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        if (current?.fencingToken !== fencingToken || current?.pid !== process.pid) {
          return false;
        }
      }
      fs.unlinkSync(lockPath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Inicia contexto persistente exclusivo para a plataforma usando a cadeia de fallback.
   * Impede que dois navegadores rodem simultaneamente na mesma conta/plataforma.
   * @param {string} platform
   * @param {object} [options]
   */
  readLaunchHealth(profileDir) {
    try {
      const value=JSON.parse(fs.readFileSync(path.join(profileDir,'.launch-health.json'),'utf8'));
      return value && typeof value==='object' && !Array.isArray(value)?value:{};
    } catch {return {};}
  }

  writeLaunchHealth(profileDir,health) {
    const target=path.join(profileDir,'.launch-health.json');
    const tmp=target+'.tmp-'+process.pid;
    try {
      fs.writeFileSync(tmp,JSON.stringify(health),{mode:0o600});
      fs.renameSync(tmp,target);
    } catch {try{fs.unlinkSync(tmp);}catch{}}
  }

  async launchPersistentContext(platform, options = {}) {
    if (this.activeBrowsers.has(platform)) {
      throw new Error(`Já existe um navegador ativo para a conta/plataforma: ${platform}`);
    }

    const pw = await this.loadPlaywright();
    const chromium = pw.chromium ?? pw;
    const profileDir = options.profileDir ?? path.join(this.dataDir, 'profiles', platform);
    this.assertIsolatedProfileDir(profileDir);
    fs.mkdirSync(profileDir, { recursive: true, mode: 0o700 });

    const { fencingToken } = this.acquireProfileLock(platform, profileDir);

    const baseOpts = {
      headless: options.headless ?? false,
      viewport: options.viewport ?? { width: 1280, height: 860 },
      acceptDownloads: options.acceptDownloads ?? false,
      ...options.launchOptions,
      chromiumSandbox: true,
    };

    const installed=this.browserLoader ? {} : detectInstalledBrowsers();
    const discovered=['chrome','msedge','brave','opera','vivaldi'].filter(id=>installed[id==='msedge'?'edge':id]);
    let chain=this.getFallbackChain(options.channels ?? (this.browserLoader ? ['chrome','msedge',null] : [...discovered,null]));
    // Never replace a connected account's legacy browser just because another is installed.
    const savedState=fs.existsSync(path.join(this.dataDir,'sessions',platform+'.state.enc'));
    const marker=path.join(profileDir,'.desapega-browser');
    let prior=null;
    try { prior=fs.readFileSync(marker,'utf8').trim(); } catch {}
    if (!this.browserLoader && !options.channels && (prior || savedState)) {
      const preferred=prior || discovered.find(id=>id==='chrome'||id==='msedge') || 'chromium';
      const target=preferred==='chromium'?null:preferred;
      if(chain.includes(target)) chain=[target,...chain.filter(id=>id!==target)];
    }
    const health=this.readLaunchHealth(profileDir);
    const healthyChain=chain.filter(ch=>!(Number(health[ch??'chromium']?.retryAt)>Date.now()));
    if(!healthyChain.length){
      this.releaseProfileLock(profileDir,fencingToken);
      const err=new Error('Navegadores em pausa temporária por falha de inicialização.');
      err.code=FAILURE_REASONS.BROWSER_LAUNCH_FAILED;
      throw err;
    }
    const attempts = [];
    let lastError = null;

    for (const channel of healthyChain) {
      const label = channel ?? 'chromium';
      const custom=['brave','opera','vivaldi'].includes(channel);
      if(custom && !installed[channel]) continue;
      const attemptOpts=custom ? {...baseOpts,executablePath:installed[channel]} : channel ? {...baseOpts,channel} : {...baseOpts};
      try {
        // Custom engines receive their own dedicated directory; the platform lock remains shared.
        const launchDir=custom ? path.join(profileDir,'browser-'+channel) : profileDir;
        fs.mkdirSync(launchDir,{recursive:true,mode:0o700});
        const context = await chromium.launchPersistentContext(launchDir, attemptOpts);
        if(!this.browserLoader) {try {fs.writeFileSync(marker,label,{mode:0o600});}catch{}}
        delete health[label];
        this.writeLaunchHealth(profileDir,health);
        this.validatedChannel = label;
        this.activeBrowsers.set(platform, {
          channel: label,
          fencingToken,
          profileDir,
          startedAt: new Date().toISOString(),
        });

        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          if (this.activeBrowsers.get(platform)?.fencingToken === fencingToken) this.activeBrowsers.delete(platform);
          this.releaseProfileLock(profileDir, fencingToken);
          if (typeof options.onContextClosed === 'function') {
            try {
              options.onContextClosed({ platform, fencingToken, reason: 'context_closed' });
            } catch {
              // Ignora erro no callback
            }
          }
        };

        if (typeof context.on === 'function') {
          context.on('close', cleanup);
        }

        const origClose = typeof context.close === 'function' ? context.close.bind(context) : null;
        if (origClose) {
          context.close = async () => {
            const result = await origClose();
            cleanup();
            return result;
          };
        }

        return { context, channel: label, fencingToken, profileDir, attempts };
      } catch (err) {
        const classified = classifyBrowserFailure(err);
        attempts.push({ channel: label, error: classified.messagePtBr, code: classified.code });
        lastError = err;
        if(classified.code===FAILURE_REASONS.BROWSER_LAUNCH_FAILED){
          health[label]={reason:classified.code,retryAt:Date.now()+60_000};
          this.writeLaunchHealth(profileDir,health);
        }
        // Nunca trocar de navegador para contornar bloqueio anti-bot ou permissão negada
        if ([FAILURE_REASONS.PLATFORM_BLOCK,FAILURE_REASONS.PERMISSION_DENIED,FAILURE_REASONS.NOT_LOGGED_IN,FAILURE_REASONS.DNS_ERROR].includes(classified.code)) {
          this.releaseProfileLock(profileDir, fencingToken);
          throw err;
        }
      }
    }

    this.releaseProfileLock(profileDir, fencingToken);
    const finalErr = lastError ?? new Error('Nenhum navegador compatível pôde ser iniciado.');
    finalErr.code = FAILURE_REASONS.BROWSER_LAUNCH_FAILED;
    finalErr.attempts = attempts;
    throw finalErr;
  }

  releaseActive(platform) {
    const info = this.activeBrowsers.get(platform);
    if (info?.profileDir) {
      this.releaseProfileLock(info.profileDir, info.fencingToken ?? null);
    }
    this.activeBrowsers.delete(platform);
  }

  #findWindowsExecutable(browserId) {
    if (process.platform !== 'win32') return null;
    const candidates = {
      chrome: [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      ],
      msedge: [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ],
      chromium: [],
    }[browserId] ?? [];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }
}
