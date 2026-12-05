import { acquireProcessLease } from './runtime/instance-lease.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Detecta se a aplicação está rodando em modo empacotado/instalado no Windows.
 */
export function isPackagedApp() {
  if (process.env.DESAPEGA_PACKAGED === '1' || process.env.DESAPEGA_PACKAGED === 'true') {
    return true;
  }
  if (process.env.TAURI_ENV_PLATFORM || process.pkg) {
    return true;
  }
  // The Tauri launcher explicitly sets DESAPEGA_PACKAGED. A normal Node.js
  // installation in Program Files (or a developer checkout) is not packaging.
  return false;
}

/**
 * Resolve o diretório de dados padrão de forma portável:
 * - Overrides explícitos e DESAPEGA_DATA_DIR têm prioridade (dev/testes).
 * - Em modo empacotado/instalado no Windows, usa %LOCALAPPDATA%\Desapega.
 * - Em desenvolvimento/testes sem override, mantém './data'.
 */
export function resolveDataDir(overrides = {}) {
  if (overrides.dataDir) return path.resolve(overrides.dataDir);
  if (process.env.DESAPEGA_DATA_DIR) return path.resolve(process.env.DESAPEGA_DATA_DIR);

  if (isPackagedApp()) {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Desapega');
  }

  return path.resolve('./data');
}

/**
 * Retorna todos os caminhos portáveis derivados de dataDir, sem caminhos fixos de dev.
 */
export function getAppPaths(dataDir) {
  const root = path.resolve(dataDir);
  return {
    dataDir: root,
    dbPath: path.join(root, 'desapega.sqlite'),
    uploadsDir: path.join(root, 'uploads'),
    backupsDir: path.join(root, 'backups'),
    logsDir: path.join(root, 'logs'),
    sessionsDir: path.join(root, 'sessions'),
    evidenceDir: path.join(root, 'evidence'),
    lockPath: path.join(root, 'desapega.lock'),
  };
}

/**
 * Verifica se um PID ainda está em execução no sistema operacional.
 */
function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM indica que o processo existe, mas sem permissão de sinal.
    return err?.code === 'EPERM';
  }
}

/**
 * Adquire um lock de instância única no diretório de dados (lockfile com PID).
 * Remove locks órfãos caso o processo anterior não esteja mais ativo.
 */
export function acquireInstanceLock(dataDir, options = {}) {
  return acquireProcessLease(dataDir, options);
}

export function releaseInstanceLock(lock) {
  if (lock && typeof lock.release === 'function') {
    lock.release();
  }
}

function parseBoolFlag(value, defaultValue = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  }
  return defaultValue;
}

/**
 * Cria um objeto de configuração imutável/estruturado para a aplicação.
 */
export function createConfig(overrides = {}) {
  const dataDir = resolveDataDir(overrides);
  const paths = getAppPaths(dataDir);
  const livePublishingEnabled = parseBoolFlag(
    overrides.livePublishingEnabled ?? process.env.DESAPEGA_LIVE_PUBLISHING,
    false,
  );

  return {
    host: overrides.host ?? process.env.DESAPEGA_HOST ?? '127.0.0.1',
    port: Number(overrides.port ?? process.env.DESAPEGA_PORT ?? 4177),
    dataDir,
    paths,
    browser: overrides.browser ?? process.env.DESAPEGA_BROWSER ?? 'chromium',
    nativeFileDialogEnabled: parseBoolFlag(overrides.nativeFileDialogEnabled ?? process.env.DESAPEGA_NATIVE_FILE_DIALOG, false),
    flauiEnabled: parseBoolFlag(overrides.flauiEnabled ?? process.env.DESAPEGA_FLAUI_ENABLED, false),
    localMcpEnabled: parseBoolFlag(overrides.localMcpEnabled ?? process.env.DESAPEGA_LOCAL_MCP, false),
    externalObserversEnabled: parseBoolFlag(overrides.externalObserversEnabled ?? process.env.DESAPEGA_EXTERNAL_OBSERVERS, false),
    extensionObserverEnabled: parseBoolFlag(overrides.extensionObserverEnabled ?? process.env.DESAPEGA_EXTENSION_OBSERVER, true),
    // Internal runtime controls; no external environment switch can shorten polling.
    disableBackgroundWorker: overrides.disableBackgroundWorker === true,
    disableAutoRestore: overrides.disableAutoRestore === true,
    workerIntervalMs: Number.isSafeInteger(overrides.workerIntervalMs) && overrides.workerIntervalMs >= 50 && overrides.workerIntervalMs <= 60000 ? overrides.workerIntervalMs : 3000,
    syncInboxIntervalMs: Number.isSafeInteger(overrides.syncInboxIntervalMs) && overrides.syncInboxIntervalMs >= 1000 && overrides.syncInboxIntervalMs <= 3600000 ? overrides.syncInboxIntervalMs : 1200000,
    inboxWakeOnHints: overrides.inboxWakeOnHints === true,
    packaged: isPackagedApp(),
    livePublishingEnabled,
    marketplaceAuthorizationFile: overrides.marketplaceAuthorizationFile ?? process.env.DESAPEGA_PLATFORM_AUTHORIZATION_FILE ?? null,
    olxApiConfigFile: overrides.olxApiConfigFile ?? process.env.DESAPEGA_OLX_API_CONFIG_FILE ?? null,
  };
}

/**
 * Alias conveniente para obter a configuração atual.
 */
export function getConfig(overrides = {}) {
  return createConfig(overrides);
}

/**
 * Compatibilidade retroativa com o código original.
 */
export function appConfig(overrides = {}) {
  return createConfig(overrides);
}
