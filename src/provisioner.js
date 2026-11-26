import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { checkWebView2Runtime, detectInstalledBrowsers, testBrowserLaunch } from './diagnostics.js';
import { isDpapiAvailable, encryptSecret, decryptSecret } from './security.js';
import { now } from './utils.js';

const require = createRequire(import.meta.url);

export const PROVISION_STATES = Object.freeze({
  NAO_INICIADO: 'nao_iniciado',
  VERIFICANDO: 'verificando',
  PREPARANDO: 'preparando',
  PRONTO: 'pronto',
  PARCIAL: 'parcial',
  PENDENTE_USUARIO: 'pendente_usuario',
  IGNORADO: 'ignorado',
  FALHA: 'falha',
  INDISPONIVEL: 'indisponivel',
});

const DEFAULT_COMPONENTS = {
  storage: {
    id: 'storage',
    name: 'Banco SQLite e Permissões',
    dependencies: ['node:sqlite'],
  },
  security: {
    id: 'security',
    name: 'Proteção DPAPI / Segredos',
    dependencies: ['@primno/dpapi'],
  },
  browser: {
    id: 'browser',
    name: 'Navegador de Automação (Chrome / Edge / Chromium)',
    dependencies: ['playwright'],
  },
  webview2: {
    id: 'webview2',
    name: 'Microsoft Edge WebView2 Runtime',
    dependencies: [],
  },
};

const SETTINGS_KEY = 'provisioner.components';

function resolvePlaywrightCli() {
  try {
    const pwPkg = path.dirname(require.resolve('playwright/package.json'));
    const cli = path.join(pwPkg, 'cli.js');
    if (fs.existsSync(cli)) return cli;
  } catch {
    // Tenta playwright-core como fallback.
  }
  try {
    const corePkg = path.dirname(require.resolve('playwright-core/package.json'));
    const cli = path.join(corePkg, 'cli.js');
    if (fs.existsSync(cli)) return cli;
  } catch {
    // Sem CLI local.
  }
  return null;
}

function getPlaywrightChromiumInfo() {
  try {
    const pw = require('playwright');
    const execPath = pw?.chromium?.executablePath?.();
    const exists = Boolean(execPath && fs.existsSync(execPath));
    const version = require('playwright/package.json')?.version || null;
    return { available: exists, execPath: execPath || null, version };
  } catch {
    return { available: false, execPath: null, version: null };
  }
}

/**
 * Provisionador automático persistente de componentes do Desapega.
 * Mantém estado por componente no SQLite (`settings`) e suporta instalação
 * sob demanda do Chromium do Playwright com verificação de integridade e retentativas limitadas.
 */
export class Provisioner {
  constructor({ store, config = {}, installerRunner = null } = {}) {
    if (!store) throw new Error('Store é obrigatório para o Provisioner.');
    this.store = store;
    this.config = config;
    this.installerRunner = installerRunner;
    this.inflightProvisioning = null;
    this.inflightBrowser = null;
  }

  _loadMap() {
    const saved = this.store.getSetting(SETTINGS_KEY, {});
    const map = {};
    for (const [id, meta] of Object.entries(DEFAULT_COMPONENTS)) {
      map[id] = {
        id,
        name: meta.name,
        state: PROVISION_STATES.NAO_INICIADO,
        version: null,
        integrityOk: false,
        dependencies: meta.dependencies,
        failureReason: null,
        humanAction: null,
        updatedAt: null,
        ...(saved?.[id] || {}),
      };
    }
    return map;
  }

  _saveComponent(id, patch) {
    const map = this._loadMap();
    const prev = map[id] || { id, name: id, dependencies: [] };
    map[id] = {
      ...prev,
      ...patch,
      updatedAt: now(),
    };
    this.store.setSetting(SETTINGS_KEY, map);
    return map[id];
  }

  getStatus() {
    const components = this._loadMap();
    const list = Object.values(components);
    let overallState = PROVISION_STATES.PRONTO;
    if (list.some((c) => c.state === PROVISION_STATES.FALHA || c.state === PROVISION_STATES.INDISPONIVEL)) {
      overallState = PROVISION_STATES.FALHA;
    } else if (list.some((c) => c.state === PROVISION_STATES.PREPARANDO || c.state === PROVISION_STATES.VERIFICANDO)) {
      overallState = PROVISION_STATES.PREPARANDO;
    } else if (
      list.some((c) =>
        [PROVISION_STATES.NAO_INICIADO, PROVISION_STATES.PARCIAL, PROVISION_STATES.PENDENTE_USUARIO, PROVISION_STATES.IGNORADO].includes(c.state),
      )
    ) {
      overallState = PROVISION_STATES.PARCIAL;
    }

    return {
      overallState,
      components,
    };
  }

  /**
   * Marca um componente como explicitamente ignorado pelo usuário (nunca aparece como pronto/verde).
   */
  skipComponent(id, reason = 'Ignorado pelo usuário') {
    if (!DEFAULT_COMPONENTS[id]) throw new Error(`Componente desconhecido: ${id}`);
    const updated = this._saveComponent(id, {
      state: PROVISION_STATES.IGNORADO,
      failureReason: reason,
      humanAction: 'Etapa ignorada; funcionalidade dependente pode exigir configuração futura.',
    });
    this.store.audit('provisioner.skipped', { componentId: id, reason });
    return updated;
  }

  resetComponent(id) {
    if (!DEFAULT_COMPONENTS[id]) throw new Error(`Componente desconhecido: ${id}`);
    return this._saveComponent(id, {
      state: PROVISION_STATES.NAO_INICIADO,
      integrityOk: false,
      failureReason: null,
      humanAction: null,
    });
  }

  /**
   * Verifica todos os componentes locais sem baixar arquivos externos.
   */
  async checkComponents({ onProgress = null } = {}) {
    const emit = (ev) => {
      if (typeof onProgress === 'function') onProgress(ev);
    };

    // 1. Storage
    this._saveComponent('storage', { state: PROVISION_STATES.VERIFICANDO });
    emit({ id: 'storage', state: PROVISION_STATES.VERIFICANDO });
    try {
      this.store.listProducts();
      this._saveComponent('storage', {
        state: PROVISION_STATES.PRONTO,
        version: `sqlite-v${this.store.getSchemaVersion()}`,
        integrityOk: true,
        failureReason: null,
        humanAction: null,
      });
    } catch (err) {
      this._saveComponent('storage', {
        state: PROVISION_STATES.INDISPONIVEL,
        integrityOk: false,
        failureReason: err.message,
        humanAction: 'Verifique permissões de escrita na pasta de dados.',
      });
    }

    // 2. Security / DPAPI
    let cryptoOk=false;
    const dpapiOk=isDpapiAvailable();
    try {
      const probe='desapega-provision-check';
      const cipher=encryptSecret(probe,{dataDir:this.store.dataDir});
      cryptoOk=decryptSecret(cipher,{dataDir:this.store.dataDir})===probe &&
        (process.platform!=='win32' || (dpapiOk && cipher.startsWith('dpapi:v1:')));
    } catch { /* a mere installed library is not proof */ }
    this._saveComponent('security', {
      state: !cryptoOk ? PROVISION_STATES.FALHA : dpapiOk ? PROVISION_STATES.PRONTO : PROVISION_STATES.PARCIAL,
      version: dpapiOk ? 'dpapi-current-user' : 'aes-256-gcm-fallback',
      integrityOk: cryptoOk,
      failureReason: !cryptoOk ? 'Teste de criptografia falhou.' : dpapiOk ? null : 'DPAPI nativo indisponível fora do Windows.',
      humanAction: cryptoOk ? null : 'Reparar a instalação e verificar a proteção das sessões.',
    });

    // 3. Browser
    this._saveComponent('browser', { state: PROVISION_STATES.VERIFICANDO });
    emit({ id: 'browser', state: PROVISION_STATES.VERIFICANDO });
    const browsers = detectInstalledBrowsers();
    const pwInfo = getPlaywrightChromiumInfo();
    const launch = await testBrowserLaunch({dataDir:this.store.dataDir,browsers,force:true});
    if (launch.ok) {
      const activeVersion =
        browsers.details[launch.channel === 'msedge' ? 'edge' : launch.channel]?.version ||
        pwInfo.version ||
        'detectado';
      this._saveComponent('browser', {
        state: PROVISION_STATES.PRONTO,
        version: activeVersion,
        integrityOk: true,
        failureReason: null,
        humanAction: null,
      });
    } else {
      this._saveComponent('browser', {
        state: PROVISION_STATES.PENDENTE_USUARIO,
        version: pwInfo.version,
        integrityOk: false,
        failureReason: launch.error || 'Nenhum navegador passou no teste de inicialização.',
        humanAction: 'Clique em "Preparar navegador" para instalar o Chromium do Playwright.',
      });
    }

    // 4. WebView2
    const wv2 = checkWebView2Runtime();
    this._saveComponent('webview2', {
      state: wv2.available ? PROVISION_STATES.PRONTO : process.platform === 'win32' ? PROVISION_STATES.PENDENTE_USUARIO : PROVISION_STATES.PRONTO,
      version: wv2.version || (wv2.available ? 'installed' : null),
      integrityOk: wv2.available || process.platform !== 'win32',
      failureReason: wv2.available ? null : wv2.detail,
      humanAction: wv2.available || process.platform !== 'win32' ? null : 'Instale o Microsoft Edge WebView2 Runtime.',
    });

    return this.getStatus();
  }

  async _runPlaywrightInstall({ onProgress = null } = {}) {
    if (typeof this.installerRunner === 'function') {
      return await this.installerRunner({ onProgress });
    }

    const cliPath = resolvePlaywrightCli();
    if (!cliPath) throw new Error('CLI Playwright empacotada não encontrada; reparar instalação.');
    const cmd = process.execPath;
    const args = [cliPath, 'install', 'chromium'];

    return await new Promise((resolve, reject) => {
      const child = spawn(cmd, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error('Tempo limite de instalação do navegador atingido.'));
      }, 5*60*1000);
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        const line = chunk.toString('utf8').trim();
        if (line && typeof onProgress === 'function') {
          onProgress({ id: 'browser', state: PROVISION_STATES.PREPARANDO, message: line.slice(0, 200) });
        }
      });
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-4000);
      });
      child.on('error', error => {clearTimeout(timeout);reject(error);});
      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code === 0) resolve({ ok: true });
        else reject(new Error(stderr.trim() || `Instalador Playwright encerrou com código ${code}`));
      });
    });
  }

  /**
   * Provisiona o Chromium do Playwright sob demanda com retentativa limitada e checagem de integridade.
   */
  async provisionBrowser(options = {}) {
    if(this.inflightBrowser)return this.inflightBrowser;
    this.inflightBrowser=this._provisionBrowser(options);
    try{return await this.inflightBrowser;}finally{this.inflightBrowser=null;}
  }

  async _provisionBrowser({ onProgress = null, maxRetries = 2, verifyIntegrity = null, forceChromium = false } = {}) {
    const emit = (ev) => {
      if (typeof onProgress === 'function') onProgress(ev);
    };

    const checkFn = verifyIntegrity || (async () => {
      const info=getPlaywrightChromiumInfo();
      if (forceChromium && !info.available) {
        return { ...info, available: false, version: info.version };
      }
      const launch=await testBrowserLaunch({dataDir:this.store.dataDir,browsers:detectInstalledBrowsers(),force:true});
      return {...info,available:launch.ok && (!forceChromium || info.available),version:launch.channel || info.version};
    });
    const initial = await checkFn();
    if (initial.available) {
      return this._saveComponent('browser', {
        state: PROVISION_STATES.PRONTO,
        version: initial.version || 'chromium',
        selectedMethod:'verified-existing-browser',attempts:[],
        integrityOk: true,
        failureReason: null,
        humanAction: null,
      });
    }

    let lastError = null;
    const history=[];
    const attempts = Math.max(1, Math.min(3, maxRetries));

    for (let attempt = 1; attempt <= attempts; attempt++) {
      this._saveComponent('browser', {
        state: PROVISION_STATES.PREPARANDO,
        failureReason: null,
        humanAction: null,
      });
      emit({ id: 'browser', state: PROVISION_STATES.PREPARANDO, attempt, maxAttempts: attempts });

      try {
        try{await this._runPlaywrightInstall({ onProgress });}catch(err){
          history.push({attempt,method:'playwright-chromium',status:'installer_error'});
          // A failed installer may still have installed a usable browser, or another supported browser may have become available.
          const recovered=await checkFn();
          if(recovered.available){const ready=this._saveComponent('browser',{state:PROVISION_STATES.PRONTO,version:recovered.version||'chromium',integrityOk:true,failureReason:null,humanAction:null,attempts:history,selectedMethod:'verified-existing-browser'});this.store.audit('provisioner.browser.recovered',{attempt,version:ready.version});return ready;}
          throw err;
        }
        const verified = await checkFn();
        if (!verified.available) {
          throw new Error('Download concluído, mas o executável do Chromium não passou na verificação de integridade.');
        }

        const ready = this._saveComponent('browser', {
          state: PROVISION_STATES.PRONTO,
          version: verified.version || 'chromium',
          attempts:[...history,{attempt,method:'playwright-chromium',status:'verified'}],selectedMethod:'playwright-chromium',
          integrityOk: true,
          failureReason: null,
          humanAction: null,
        });
        this.store.audit('provisioner.browser.ready', { attempt, version: ready.version });
        emit({ id: 'browser', state: PROVISION_STATES.PRONTO, version: ready.version });
        return ready;
      } catch (err) {
        lastError = err?.message || String(err);
        if(!history.some(item=>item.attempt===attempt))history.push({attempt,method:'playwright-chromium',status:'verification_failed'});
        this.store.audit('provisioner.browser.attempt_failed', { attempt, error: lastError });
      }
    }

    const failed = this._saveComponent('browser', {
      state: PROVISION_STATES.FALHA,
      integrityOk: false,
      attempts:history,selectedMethod:null,
      failureReason: lastError || 'Falha ao provisionar Chromium.',
      humanAction: 'Verifique a conexão com a internet ou instale o Google Chrome / Microsoft Edge manualmente.',
    });
    emit({ id: 'browser', state: PROVISION_STATES.FALHA, error: failed.failureReason });
    return failed;
  }

  /**
   * Executa o provisionamento completo: verifica todos os componentes e prepara o navegador se necessário.
   */
  async runProvisioning(options = {}) {
    if (this.inflightProvisioning) return this.inflightProvisioning;
    this.inflightProvisioning=this._runProvisioning(options);
    try { return await this.inflightProvisioning; }
    finally { this.inflightProvisioning=null; }
  }

  async _runProvisioning({ installBrowserIfMissing = true, onProgress = null } = {}) {
    await this.checkComponents({ onProgress });
    const status = this.getStatus();
    const browsers = detectInstalledBrowsers();
    const hasOfficialChannel = Boolean(browsers.chrome || browsers.edge || browsers.details?.playwrightChromium?.available);
    if (
      installBrowserIfMissing &&
      status.components.browser.state !== PROVISION_STATES.IGNORADO &&
      (status.components.browser.state !== PROVISION_STATES.PRONTO || !hasOfficialChannel)
    ) {
      await this.provisionBrowser({ onProgress, forceChromium: !hasOfficialChannel });
    }
    return this.getStatus();
  }
}

export function createProvisioner(options) {
  return new Provisioner(options);
}
