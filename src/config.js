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
  const execPath = (process.execPath || '').toLowerCase();
  return (
    execPath.includes('\\program files') ||
    execPath.includes('\\appdata\\local\\programs') ||
    execPath.includes('\\desapega\\')
  );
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
export function acquireInstanceLock(dataDir, { lockFileName = 'desapega.lock' } = {}) {
  const resolvedDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true, mode: 0o700 });
  const lockPath = path.join(resolvedDir, lockFileName);

  const tryCreate = () => {
    const payload = JSON.stringify({
      pid: process.pid,
      startedAt: new Date().toISOString(),
      execPath: process.execPath,
    });
    const fd = fs.openSync(lockPath, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, payload, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
  };

  try {
    tryCreate();
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;

    let existingPid = null;
    try {
      const raw = fs.readFileSync(lockPath, 'utf8');
      const parsed = JSON.parse(raw);
      existingPid = Number(parsed?.pid);
    } catch {
      existingPid = null;
    }

    if (existingPid && isPidAlive(existingPid)) {
      return {
        acquired: false,
        pid: existingPid,
        lockPath,
        release: () => {},
      };
    }

    // Lock órfão ou corrompido: remove e tenta novamente.
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // Ignora erro caso outro processo tenha removido no intervalo.
    }
    try {
      tryCreate();
    } catch (retryErr) {
      if (retryErr?.code === 'EEXIST') {
        return {
          acquired: false,
          pid: existingPid,
          lockPath,
          release: () => {},
        };
      }
      throw retryErr;
    }
  }

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      const raw = fs.readFileSync(lockPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Number(parsed?.pid) === process.pid) {
        fs.unlinkSync(lockPath);
      }
    } catch {
      // Lock já removido ou inacessível.
    }
  };

  return {
    acquired: true,
    pid: process.pid,
    lockPath,
    release,
  };
}

/**
 * Libera um lock de instância previamente adquirido.
 */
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
    packaged: isPackagedApp(),
    livePublishingEnabled,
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
