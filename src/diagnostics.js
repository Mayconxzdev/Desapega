import dns from 'node:dns/promises';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { getConfig } from './config.js';
import { encryptSecret, decryptSecret, isDpapiAvailable } from './security.js';
import { Store } from './store.js';

const require = createRequire(import.meta.url);

let cachedPhysicalCores = null;
let cachedBrowserLaunch = null;
const BROWSER_LAUNCH_CACHE_MS = 60_000;

/**
 * Sonda um endpoint HTTP local com timeout curto (~800ms).
 */
async function probeHttpJson(url, timeoutMs = 800) {
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { available: false, statusCode: res.status, models: [] };
    const data = await res.json().catch(() => ({}));
    const models = Array.isArray(data?.data)
      ? data.data.map((m) => m.id).filter(Boolean)
      : Array.isArray(data?.models)
        ? data.models.map((m) => m.name || m.id).filter(Boolean)
        : [];
    return { available: true, statusCode: res.status, models };
  } catch (err) {
    return { available: false, error: err?.name || err?.message || 'unreachable', models: [] };
  }
}

/**
 * Consulta uma chave do Registro do Windows de forma segura.
 */
function queryRegistryValue(keyPath, valueName = null, timeout = 1200) {
  if (process.platform !== 'win32') return null;
  try {
    const args = ['query', keyPath, ...(valueName ? ['/v', valueName] : ['/ve'])];
    const out = execFileSync('reg', args, {
      encoding: 'utf8',
      timeout,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const match = out.match(/REG_(?:SZ|DWORD|EXPAND_SZ)\s+([^\r\n]+)/i);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

/**
 * Obtém o número de núcleos físicos e lógicos da CPU.
 */
export function getCpuInfo() {
  const cpus = os.cpus();
  const logicalCores = cpus.length;
  const model = cpus[0]?.model || 'desconhecido';

  if (cachedPhysicalCores === null) {
    if (process.platform === 'win32') {
      try {
        const out = execFileSync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            '(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum',
          ],
          { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] },
        );
        const parsed = Number(out.trim());
        if (Number.isInteger(parsed) && parsed > 0) {
          cachedPhysicalCores = parsed;
        }
      } catch {
        // Fallback conservador caso WMI/CIM não responda.
      }
    }
    if (cachedPhysicalCores === null) {
      cachedPhysicalCores = Math.max(1, Math.floor(logicalCores / 2) || logicalCores);
    }
  }

  return {
    model,
    physicalCores: cachedPhysicalCores,
    logicalCores,
  };
}

/**
 * Obtém a versão de um executável no Windows via FileVersionInfo.
 */
function getWindowsExeVersion(exePath) {
  if (process.platform !== 'win32' || !exePath || !fs.existsSync(exePath)) return null;
  try {
    const dirVersion = fs
      .readdirSync(path.dirname(exePath))
      .find((entry) => /^\d+\.\d+\.\d+\.\d+$/.test(entry));
    if (dirVersion) return dirVersion;
  } catch {
    // Segue para consulta via PowerShell.
  }
  return null;
}

/**
 * Detecta navegadores Chrome, Edge e Chromium gerenciado pelo Playwright.
 * Verifica caminhos padrão e o Registro do Windows (App Paths).
 */
export function detectInstalledBrowsers() {
  const browsers = {
    chrome: null,
    edge: null,
    brave: null,
    opera: null,
    vivaldi: null,
    details: {
      chrome: { path: null, version: null },
      edge: { path: null, version: null },
      brave: { path: null, version: null },
      opera: { path: null, version: null },
      vivaldi: { path: null, version: null },
      playwrightChromium: { available: false, path: null },
    },
  };

  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
      process.env.ProgramW6432,
    ].filter(Boolean);

    const chromeRel = path.join('Google', 'Chrome', 'Application', 'chrome.exe');
    const edgeRel = path.join('Microsoft', 'Edge', 'Application', 'msedge.exe');

    for (const root of roots) {
      if (!browsers.chrome) {
        const candidate = path.join(root, chromeRel);
        if (fs.existsSync(candidate)) browsers.chrome = candidate;
      }
      if (!browsers.edge) {
        const candidate = path.join(root, edgeRel);
        if (fs.existsSync(candidate)) browsers.edge = candidate;
      }
    }

    const extra = {
      brave: {exe:'brave.exe', rel:[['BraveSoftware','Brave-Browser','Application','brave.exe']]},
      opera: {exe:'opera.exe', rel:[['Opera','opera.exe'],['Opera GX','opera.exe'],['Programs','Opera','opera.exe'],['Programs','Opera GX','opera.exe']]},
      vivaldi: {exe:'vivaldi.exe', rel:[['Vivaldi','Application','vivaldi.exe'],['Programs','Vivaldi','Application','vivaldi.exe']]},
    };
    for(const [id,spec] of Object.entries(extra)){
      const candidates=roots.flatMap(root=>spec.rel.map(parts=>path.join(root,...parts)));
      for(const hive of ['HKCU','HKLM']){
        const key=[hive,'SOFTWARE','Microsoft','Windows','CurrentVersion','App Paths',spec.exe].join('\\');
        const reg=queryRegistryValue(key);
        if(reg) candidates.push(reg.replace(/^"|"$/g,''));
      }
      for(const dir of (process.env.PATH||'').split(path.delimiter).filter(Boolean)) candidates.push(path.join(dir,spec.exe));
      browsers[id]=candidates.find(candidate=>path.isAbsolute(candidate)&&fs.existsSync(candidate))||null;
      if(browsers[id]) browsers.details[id]={path:browsers[id],version:getWindowsExeVersion(browsers[id])};
    }
    if (!browsers.chrome) {
      const regChrome =
        queryRegistryValue('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe') ||
        queryRegistryValue('HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe');
      if (regChrome && fs.existsSync(regChrome.replace(/^"|"$/g, ''))) {
        browsers.chrome = regChrome.replace(/^"|"$/g, '');
      }
    }

    if (!browsers.edge) {
      const regEdge =
        queryRegistryValue('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe') ||
        queryRegistryValue('HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe');
      if (regEdge && fs.existsSync(regEdge.replace(/^"|"$/g, ''))) {
        browsers.edge = regEdge.replace(/^"|"$/g, '');
      }
    }
  }

  if (browsers.chrome) {
    browsers.details.chrome = { path: browsers.chrome, version: getWindowsExeVersion(browsers.chrome) };
  }
  if (browsers.edge) {
    browsers.details.edge = { path: browsers.edge, version: getWindowsExeVersion(browsers.edge) };
  }

  try {
    const pw = require('playwright');
    const execPath = pw?.chromium?.executablePath?.();
    if (execPath && fs.existsSync(execPath)) {
      browsers.details.playwrightChromium = { available: true, path: execPath };
    }
  } catch {
    // Playwright não instalado ou Chromium não baixado.
  }

  return browsers;
}

/**
 * Verifica se o Microsoft Edge WebView2 Runtime está instalado no Windows.
 */
export function checkWebView2Runtime() {
  if (process.platform !== 'win32') {
    return { available: false, status: 'indisponivel', detail: 'Não aplicável fora do Windows.' };
  }

  if (process.env.TAURI_ENV_PLATFORM) {
    return { available: true, status: 'pronto', detail: 'Executando dentro do runtime Tauri/WebView2.' };
  }

  const regKeys = [
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKLM\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKCU\\Software\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
  ];
  for (const key of regKeys) {
    const version = queryRegistryValue(key, 'pv');
    if (version) {
      return { available: true, status: 'pronto', version };
    }
  }

  const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const edgeWebViewDir = path.join(programFilesX86, 'Microsoft', 'EdgeWebView', 'Application');
  if (fs.existsSync(edgeWebViewDir)) {
    return { available: true, status: 'pronto', path: edgeWebViewDir };
  }

  return { available: false, status: 'indisponivel', detail: 'WebView2 Runtime não detectado.' };
}

/**
 * Verifica disponibilidade do Playwright no projeto.
 */
export function checkPlaywrightAvailability() {
  try {
    const resolved = require.resolve('playwright');
    return { available: true, status: 'pronto', resolved };
  } catch {
    return { available: false, status: 'indisponivel', detail: 'Playwright não instalado.' };
  }
}

/**
 * Calcula espaço livre em disco no drive de dataDir.
 */
export function getDiskSpace(targetDir) {
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const stats = fs.statfsSync(targetDir);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    const parsedRoot = path.parse(path.resolve(targetDir)).root;
    return {
      ok: true,
      drive: parsedRoot,
      freeBytes,
      totalBytes,
      freeGb: Number((freeBytes / (1024 ** 3)).toFixed(2)),
    };
  } catch (err) {
    return { ok: false, freeGb: null, error: err?.message || 'statfs_failed' };
  }
}

/**
 * Verifica configurações de proxy do Windows, DNS por domínio e conectividade HTTPS.
 * Diferencia bloqueio local de DNS (ex: facebook.com NXDOMAIN) de ausência total de internet.
 */
export async function checkNetworkAndDns({ timeoutMs = 1200 } = {}) {
  const proxy = { enabled: false, server: null };
  if (process.platform === 'win32') {
    const internetSettings = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    const enableRaw = queryRegistryValue(internetSettings, 'ProxyEnable');
    proxy.enabled = enableRaw === '0x1' || enableRaw === '1';
    if (proxy.enabled) {
      proxy.server = queryRegistryValue(internetSettings, 'ProxyServer');
    }
  }

  let dnsServers = [];
  try {
    dnsServers = dns.getServers();
  } catch {
    dnsServers = [];
  }

  const domains = ['www.olx.com.br', 'www.facebook.com', 'web.whatsapp.com'];
  const dnsResults = {};
  await Promise.all(
    domains.map(async (domain) => {
      try {
        const res = await dns.lookup(domain);
        dnsResults[domain] = { ok: true, address: res.address };
      } catch (err) {
        dnsResults[domain] = { ok: false, error: err?.code || err?.message || 'dns_failed' };
      }
    }),
  );

  let httpsReachable = false;
  try {
    const res = await fetch('https://www.olx.com.br/', {
      method: 'HEAD',
      signal: AbortSignal.timeout(timeoutMs),
    });
    httpsReachable = res.status > 0;
  } catch {
    httpsReachable = false;
  }

  const resolvedCount = Object.values(dnsResults).filter((r) => r.ok).length;
  const failedDomains = Object.entries(dnsResults)
    .filter(([, r]) => !r.ok)
    .map(([d]) => d);

  let classification = 'online';
  if (resolvedCount === 0 && !httpsReachable) {
    classification = 'offline';
  } else if (failedDomains.length > 0) {
    classification = 'local_dns_block';
  }

  return {
    online: resolvedCount > 0 || httpsReachable,
    classification,
    proxy,
    dnsServers,
    dns: dnsResults,
    failedDomains,
    httpsReachable,
  };
}

/**
 * Executa um teste real rápido de inicialização do navegador headless + contexto persistente.
 * O resultado é cacheado por 60s para evitar reabrir o navegador a cada polling da UI.
 */
export async function testBrowserLaunch({ dataDir, browsers, force = false } = {}) {
  if (!force && cachedBrowserLaunch && Date.now() - cachedBrowserLaunch.checkedAt < BROWSER_LAUNCH_CACHE_MS) {
    return cachedBrowserLaunch.result;
  }

  let result = { ok: false, channel: null, error: 'Playwright indisponível' };
  try {
    const { chromium } = require('playwright');
    const probeProfileDir = path.join(path.resolve(dataDir), 'profiles', '_diag_probe');
    fs.mkdirSync(probeProfileDir, { recursive: true, mode: 0o700 });

    const channels = [];
    if (browsers?.chrome) channels.push('chrome');
    if (browsers?.edge) channels.push('msedge');
    for(const id of ['brave','opera','vivaldi']) if(browsers?.[id]) channels.push(id);
    channels.push(undefined);

    for (const channel of channels) {
      let context = null;
      try {
        context = await chromium.launchPersistentContext(probeProfileDir, {
          ...(['brave','opera','vivaldi'].includes(channel) ? {executablePath:browsers[channel]} : channel ? {channel} : {}),
          headless: true,
          chromiumSandbox: true,
          timeout: 8000,
        });
        const page = context.pages()[0] || (await context.newPage());
        await page.setContent('<html><body>ok</body></html>');
        result = { ok: true, channel: channel || 'chromium' };
        break;
      } catch (err) {
        result = { ok: false, channel: channel || 'chromium', error: err?.message || 'launch_failed' };
      } finally {
        if (context) await context.close().catch(() => {});
      }
    }
  } catch (err) {
    result = { ok: false, channel: null, error: err?.message || 'playwright_load_failed' };
  }

  cachedBrowserLaunch = { checkedAt: Date.now(), result };
  return result;
}

/**
 * Executa autoteste de banco SQLite, DPAPI, fila de tarefas, permissões e recuperação.
 */
function runSelfTest(config, existingStore = null) {
  const result = {
    permissionsOk: false,
    sqliteOk: false,
    queueRecoveryOk: false,
    dpapiRoundtripOk: false,
    schemaVersion: null,
    error: null,
  };

  try {
    const probeText = `dpapi-diag-${process.pid}`;
    const encrypted = encryptSecret(probeText, { dataDir: config.dataDir });
    const decrypted = decryptSecret(encrypted, { dataDir: config.dataDir });
    result.dpapiRoundtripOk = decrypted === probeText;
  } catch (err) {
    result.dpapiRoundtripOk = false;
    result.error = `Falha no roundtrip DPAPI: ${err.message}`;
  }

  try {
    fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
    const probeFile = path.join(config.dataDir, `.perm-check-${process.pid}.tmp`);
    fs.writeFileSync(probeFile, 'ok', 'utf8');
    fs.unlinkSync(probeFile);
    result.permissionsOk = true;
  } catch (err) {
    result.error = `Sem permissão de escrita em ${config.dataDir}: ${err.message}`;
    return result;
  }

  let localStore = existingStore;
  let shouldClose = false;
  try {
    if (!localStore) {
      localStore = new Store(config.dataDir);
      shouldClose = true;
    }
    result.schemaVersion = localStore.getSchemaVersion();
    localStore.listProducts();
    result.sqliteOk = true;

    const memStore = new Store(null, { memory: true });
    try {
      const prod = memStore.addProduct({
        title: 'Teste Diagnóstico',
        price: 100,
        description: 'Autoteste interno',
      });
      const job = memStore.addPrepareJob(prod.id, 'olx');
      memStore.claimNextJob();
      const recovered = memStore.recoverInterruptedJobs();
      result.queueRecoveryOk =
        recovered.length === 1 && recovered[0].id === job.id && recovered[0].status === 'queued';
    } finally {
      memStore.close();
    }
  } catch (err) {
    result.error = err.message;
  } finally {
    if (shouldClose && localStore) localStore.close();
  }

  return result;
}

/**
 * Executa diagnóstico completo do ambiente Windows, hardware, navegadores, rede/DNS, IA local e banco.
 * Diferencia explicitamente os estados: `pronto`, `homologacao_real` e `indisponivel`.
 */
export async function runDiagnostics({
  config = null,
  store = null,
  skipNetwork = false,
  skipBrowserLaunch = true,
  force = false,
  timeoutMs = 800,
} = {}) {
  const cfg = config || getConfig();
  const cpu = getCpuInfo();
  const totalRamBytes = os.totalmem();
  const freeRamBytes = os.freemem();
  const disk = getDiskSpace(cfg.dataDir);
  const browsers = detectInstalledBrowsers();
  const webview2 = checkWebView2Runtime();
  const playwright = checkPlaywrightAvailability();
  const selfTest = runSelfTest(cfg, store);

  const [ollama, lmstudio, network, browserLaunch] = await Promise.all([
    skipNetwork
      ? Promise.resolve({ available: false, skipped: true, models: [] })
      : probeHttpJson('http://127.0.0.1:11434/v1/models', timeoutMs),
    skipNetwork
      ? Promise.resolve({ available: false, skipped: true, models: [] })
      : probeHttpJson('http://127.0.0.1:1234/v1/models', timeoutMs),
    skipNetwork
      ? Promise.resolve({ online: null, skipped: true, classification: 'skipped', failedDomains: [] })
      : checkNetworkAndDns({ timeoutMs: Math.max(timeoutMs, 1200) }),
    skipBrowserLaunch
      ? Promise.resolve({ ok: null, skipped: true })
      : testBrowserLaunch({ dataDir: cfg.dataDir, browsers, force }),
  ]);

  const hasBrowser = Boolean(
    browsers.chrome || browsers.edge || browsers.brave || browsers.opera || browsers.vivaldi || browsers.details.playwrightChromium.available,
  );
  const coreOk = selfTest.permissionsOk && selfTest.sqliteOk && selfTest.queueRecoveryOk && selfTest.dpapiRoundtripOk;

  const checks = [
    {
      id: 'storage_db',
      name: 'Banco SQLite, Fila e Permissões',
      status: selfTest.permissionsOk && selfTest.sqliteOk && selfTest.queueRecoveryOk ? 'pronto' : 'indisponivel',
      detail:
        selfTest.permissionsOk && selfTest.sqliteOk
          ? `SQLite v${selfTest.schemaVersion} operacional em ${cfg.dataDir}`
          : selfTest.error || 'Falha no autoteste de armazenamento',
    },
    {
      id: 'dpapi_security',
      name: 'Proteção de Segredos (DPAPI)',
      status: selfTest.dpapiRoundtripOk
        ? isDpapiAvailable()
          ? 'pronto'
          : 'homologacao_real'
        : 'indisponivel',
      detail: selfTest.dpapiRoundtripOk
        ? isDpapiAvailable()
          ? 'Windows DPAPI (CurrentUser) ativo e verificado'
          : 'Fallback AES-256-GCM local verificado (fora do Windows DPAPI)'
        : selfTest.error || 'Falha na criptografia de segredos',
    },
    {
      id: 'browser_automation',
      name: 'Navegador & Playwright',
      status:
        hasBrowser && playwright.available && (skipBrowserLaunch || browserLaunch.ok)
          ? 'pronto'
          : playwright.available
            ? 'homologacao_real'
            : 'indisponivel',
      detail: playwright.available
        ? `Playwright pronto; Chrome: ${browsers.chrome ? 'sim' : 'não'}, Edge: ${browsers.edge ? 'sim' : 'não'}, Brave: ${browsers.brave ? 'sim' : 'não'}, Opera: ${browsers.opera ? 'sim' : 'não'}, Vivaldi: ${browsers.vivaldi ? 'sim' : 'não'}, Chromium embutido: ${browsers.details.playwrightChromium.available ? 'sim' : 'não'}`
        : 'Playwright indisponível',
    },
    {
      id: 'webview2',
      name: 'WebView2 Runtime',
      status: webview2.available ? 'pronto' : process.platform === 'win32' ? 'homologacao_real' : 'pronto',
      detail: webview2.available ? `Disponível (${webview2.version || webview2.path || 'Tauri'})` : webview2.detail,
    },
    {
      id: 'network_dns',
      name: 'Rede, Proxy e DNS das Plataformas',
      status: network.skipped
        ? 'homologacao_real'
        : network.classification === 'online'
          ? 'pronto'
          : network.classification === 'local_dns_block'
            ? 'homologacao_real'
            : 'indisponivel',
      detail: network.skipped
        ? 'Verificação de rede ignorada'
        : network.classification === 'online'
          ? 'DNS e HTTPS operacionais para OLX, Facebook e WhatsApp'
          : network.classification === 'local_dns_block'
            ? `Bloqueio/falha local de DNS para: ${network.failedDomains.join(', ')}`
            : 'Sem conectividade com a internet',
    },
    {
      id: 'local_ai',
      name: 'IA Local (Ollama / LM Studio)',
      status: ollama.available || lmstudio.available ? 'pronto' : 'homologacao_real',
      detail: ollama.available
        ? `Ollama ativo (${ollama.models.length} modelos)`
        : lmstudio.available
          ? `LM Studio ativo (${lmstudio.models.length} modelos)`
          : 'Nenhum servidor local detectado (modo determinístico ou nuvem disponível)',
    },
    {
      id: 'live_publishing_gate',
      name: 'Publicação Real e Homologação',
      status: cfg.livePublishingEnabled ? 'pronto' : 'homologacao_real',
      detail: cfg.livePublishingEnabled
        ? 'Publicação ao vivo habilitada (requer contas conectadas)'
        : 'Modo seguro ativo (rascunhos locais; publicação externa aguardando homologação)',
    },
  ];

  let overallStatus = 'pronto';
  if (!coreOk || (disk.ok && disk.freeBytes < 50 * 1024 * 1024)) {
    overallStatus = 'indisponivel';
  } else if (checks.some((c) => c.status !== 'pronto')) {
    overallStatus = 'homologacao_real';
  }

  return {
    timestamp: new Date().toISOString(),
    status: overallStatus,
    system: {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      nodeVersion: process.version,
      cpu,
      cpuModel: cpu.model,
      cpuCores: cpu.logicalCores,
      memory: {
        totalBytes: totalRamBytes,
        freeBytes: freeRamBytes,
        totalGb: Number((totalRamBytes / (1024 ** 3)).toFixed(2)),
        freeGb: Number((freeRamBytes / (1024 ** 3)).toFixed(2)),
      },
      totalRamGb: Number((totalRamBytes / (1024 ** 3)).toFixed(2)),
      freeRamGb: Number((freeRamBytes / (1024 ** 3)).toFixed(2)),
      disk,
    },
    paths: cfg.paths,
    browsers,
    webview2,
    playwright,
    browserLaunch,
    aiProbes: { ollama, lmstudio },
    network,
    selfTest,
    checks,
  };
}
