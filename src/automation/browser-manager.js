import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';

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
      { id: 'chromium', label: 'Playwright Chromium', channel: null },
    ];
    const results = [];
    for (const item of channels) {
      const exePath = this.#findWindowsExecutable(item.id);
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
    if (fs.existsSync(lockPath)) {
      try {
        const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        if (existing?.pid && existing.pid !== process.pid) {
          let alive = false;
          try {
            process.kill(existing.pid, 0);
            alive = true;
          } catch {
            alive = false;
          }
          if (alive) {
            throw new Error(
              `Perfil ${platform} bloqueado por outro processo ativo (PID ${existing.pid}, token ${existing.fencingToken}).`
            );
          }
        }
      } catch (err) {
        if (err.message.includes('bloqueado por outro processo')) throw err;
      }
    }

    this.fencingCounter += 1;
    const lockData = {
      platform,
      pid: process.pid,
      fencingToken: this.fencingCounter,
      acquiredAt: new Date().toISOString(),
    };
    fs.writeFileSync(lockPath, JSON.stringify(lockData), { mode: 0o600 });
    return { lockPath, fencingToken: lockData.fencingToken };
  }

  releaseProfileLock(profileDir, fencingToken = null) {
    const lockPath = path.join(profileDir, '.desapega.lock');
    if (!fs.existsSync(lockPath)) return false;
    try {
      if (fencingToken !== null) {
        const current = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        if (current?.fencingToken && current.fencingToken !== fencingToken) {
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
    };

    const chain = this.getFallbackChain(options.channels ?? ['chrome', 'msedge', null]);
    const attempts = [];
    let lastError = null;

    for (const channel of chain) {
      const label = channel ?? 'chromium';
      const attemptOpts = channel ? { ...baseOpts, channel } : { ...baseOpts };
      try {
        const context = await chromium.launchPersistentContext(profileDir, attemptOpts);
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
          this.activeBrowsers.delete(platform);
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
            cleanup();
            return origClose();
          };
        }

        return { context, channel: label, fencingToken, profileDir, attempts };
      } catch (err) {
        const classified = classifyBrowserFailure(err);
        attempts.push({ channel: label, error: classified.messagePtBr, code: classified.code });
        lastError = err;
        // Nunca trocar de navegador para contornar bloqueio anti-bot ou permissão negada
        if (classified.code === FAILURE_REASONS.PLATFORM_BLOCK) {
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
