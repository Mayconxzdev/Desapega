import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/**
 * Consulta uma chave do Registro do Windows de forma segura.
 */
export function queryRegistryValue(keyPath, valueName = null, timeout = 1200) {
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
