import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let appVersion = process.env.DESAPEGA_VERSION || 'unknown';
try {
  appVersion = typeof __DESAPEGA_VERSION__ !== 'undefined'
    ? __DESAPEGA_VERSION__
    : JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')).version || appVersion;
} catch {}

function errorCode(message) {
  const value = String(message || '').toLowerCase();
  if (!value) return null;
  if (/bad mac|badsession|logged out|logged_out/.test(value)) return 'whatsapp_session_invalid';
  if (/dns|eai_again|enotfound|err_name_not_resolved/.test(value)) return 'network_dns';
  if (/timeout|timed out|etimedout/.test(value)) return 'network_timeout';
  if (/401|403|unauthorized|forbidden/.test(value)) return 'authorization';
  if (/sqlite|database|sql/.test(value)) return 'local_database';
  if (/dpapi|decrypt|credential/.test(value)) return 'credential_protection';
  if (/captcha|cloudflare|challenge|2fa/.test(value)) return 'platform_restriction';
  return 'integration_failure';
}

export function buildSupportReport({
  reportId,
  generatedAt,
  appVersion: version,
  releaseId,
  diagnostics,
  accounts,
  whatsapp,
  telegram,
  ai,
  extension,
  worker,
  supervisor,
  jobCounts,
  recentJobs,
  recentAudit,
  livePublishingEnabled,
  setup,
}) {
  const channels = {
    whatsapp: {
      status: String(whatsapp?.status || 'disconnected'),
      sessionProblem: errorCode(whatsapp?.lastError) === 'whatsapp_session_invalid',
      repairableSession: whatsapp?.canRepairSession===true,
      disconnectReason: String(whatsapp?.disconnectReason || '').slice(0, 48) || null,
      lastErrorCode: errorCode(whatsapp?.lastError),
    },
    telegram: {
      enabled: telegram?.enabled === true,
      running: telegram?.running === true,
      authorizedChatCount: Array.isArray(telegram?.allowedChatIds) ? telegram.allowedChatIds.length : 0,
      lastErrorCode: errorCode(telegram?.lastError),
    },
  };
  const aiStatus = ai?.commercialGateway ?? {};
  // O endpoint /api/ai/status coloca freeCloud no nível raiz; preservar suporte a fixtures antigas.
  const cloud = ai?.freeCloud ?? aiStatus?.freeCloud ?? {};
  const workerStatus = worker || {};
  const supervisorStatus = supervisor || {};
  const diagnosticsChecks = (Array.isArray(diagnostics?.checks) ? diagnostics.checks : []).map(check => ({
    id: String(check?.id || 'unknown').slice(0, 64),
    status: String(check?.status || 'unknown').slice(0, 32),
  }));
  const errorCodes = [...new Set([
    channels.whatsapp.lastErrorCode,
    channels.telegram.lastErrorCode,
    ...diagnosticsChecks.filter(check => check.status === 'indisponivel').map(check => check.id),
  ].filter(Boolean))];

  return {
    schema: 'desapega-support-report-v1',
    reportId,
    generatedAt,
    scope: 'local_diagnostics_no_conversations_or_credentials',
    application: {
      version: String(version || appVersion).slice(0, 32),
      releaseId: typeof releaseId === 'string' && /^[a-f0-9]{64}$/i.test(releaseId) ? releaseId : null,
      livePublishingEnabled: livePublishingEnabled === true,
    },
    runtime: {
      platform: diagnostics?.system?.platform || process.platform,
      architecture: diagnostics?.system?.arch || process.arch,
      node: diagnostics?.system?.nodeVersion || process.version,
      totalMemoryGiB: diagnostics?.system?.memory?.totalGb ?? null,
      freeMemoryGiB: diagnostics?.system?.memory?.freeGb ?? null,
      freeDiskGiB: diagnostics?.system?.disk?.freeGb ?? null,
      checks: diagnosticsChecks,
      selfTest: {
        permissionsOk: diagnostics?.selfTest?.permissionsOk === true,
        sqliteOk: diagnostics?.selfTest?.sqliteOk === true,
        queueRecoveryOk: diagnostics?.selfTest?.queueRecoveryOk === true,
        dpapiRoundtripOk: diagnostics?.selfTest?.dpapiRoundtripOk === true,
        schemaVersion: Number.isSafeInteger(diagnostics?.selfTest?.schemaVersion) ? diagnostics.selfTest.schemaVersion : null,
        errorCode: errorCode(diagnostics?.selfTest?.error),
      },
      network: {
        classification: String(diagnostics?.network?.classification || 'unknown').slice(0, 32),
        online: diagnostics?.network?.online ?? null,
        failedDomains: Array.isArray(diagnostics?.network?.failedDomains)
          ? diagnostics.network.failedDomains.map(domain => String(domain).slice(0, 128))
          : [],
      },
      browsers: ['chrome', 'edge', 'brave', 'opera', 'vivaldi'].map(id => ({
        id,
        detected: Boolean(diagnostics?.browsers?.[id]),
      })),
      webview2: { available: diagnostics?.webview2?.available === true },
      browserLaunch: {
        skipped: diagnostics?.browserLaunch?.skipped === true,
        ok: diagnostics?.browserLaunch?.ok ?? null,
      },
    },
    accounts: (Array.isArray(accounts) ? accounts : []).map(account => ({
      platform: String(account?.platform || 'unknown').slice(0, 24),
      status: String(account?.status || 'unknown').slice(0, 32),
      sessionSaved: account?.hasSession === true,
      lastCheckedAt: account?.lastCheckedAt || null,
    })),
    channels,
    intelligence: {
      provider: String(aiStatus?.provider || 'deterministic').slice(0, 40),
      degradation: String(aiStatus?.degradation || 'L3').slice(0, 48),
      freeCloudProvider: String(cloud?.provider || 'none').slice(0, 32),
      freeCloudHealth: String(cloud?.health?.state || 'unknown').slice(0, 32),
      freeCloudRequestsToday: Number.isSafeInteger(cloud?.dailyRequests) ? cloud.dailyRequests : 0,
      freeCloudDailyLimit: Number.isSafeInteger(cloud?.dailyLimit) ? cloud.dailyLimit : null,
      connectedFreeCloudProviders: Array.isArray(cloud?.connectedProviders)
        ? cloud.connectedProviders.map(item => String(item).slice(0, 32))
        : [],
      pendingFreeCloudProviders: Array.isArray(cloud?.pendingProviders)
        ? cloud.pendingProviders.map(item => String(item).slice(0, 32))
        : [],

    },
    companion: {
      connectedClients: Number.isSafeInteger(extension?.connectedClients) ? extension.connectedClients : 0,
      activeClients: Number.isSafeInteger(extension?.activeClients) ? extension.activeClients : 0,
      pendingCommands: Number.isSafeInteger(extension?.pendingCommands) ? extension.pendingCommands : 0,
      nativeMessagingStatus: String(extension?.nativeMessagingStatus || 'unknown').slice(0, 40),
      registrations: (Array.isArray(extension?.nativeMessagingRegistrations)?extension.nativeMessagingRegistrations:[]).map(item=>({
        browser:String(item?.browser||'unknown').slice(0,24),
        status:String(item?.status||'unknown').slice(0,32),
        supported:item?.supported===true,
        registered:item?.registered===true,
        manifestExists:item?.manifestExists===true,
        manifestValid:item?.manifestValid===true,
        managed:item?.managed===true,
      })),
    },
    runtimeState: {
      paused: workerStatus.paused === true,
      running: workerStatus.running === true,
      recovering: supervisorStatus.recoveryRequired === true,
      queueCounts: jobCounts,
      setupCompleted: setup?.completed === true,
      rulesConfirmed: setup?.rulesConfirmed === true,
    },
    recentFailures: (Array.isArray(recentJobs)?recentJobs:[]).filter(job =>
      job?.error||['failed','needs_attention','awaiting_verification'].includes(job?.status)).slice(-20).map(job=>({
        platform:['olx','facebook','whatsapp','telegram'].includes(job?.platform)?job.platform:'other',
        operation:/^[a-z-]{1,64}$/i.test(String(job?.kind||''))?job.kind:'unknown',
        status:/^[a-z_]{1,40}$/i.test(String(job?.status||''))?job.status:'unknown',
        errorCode:errorCode(job?.error),
      })),
    recentEvents: (Array.isArray(recentAudit)?recentAudit:[]).slice(0,30).map(event=>({
      action:/^[a-z0-9_.:-]{1,80}$/i.test(String(event?.action||''))?event.action:'other',
      status:/^[a-z_]{1,40}$/i.test(String(event?.status||''))?event.status:'unknown',
      at:event?.createdAt||null,
      platform:['olx','facebook','whatsapp','telegram'].includes(event?.details?.platform)?event.details.platform:null,
      errorCode:errorCode(event?.details?.code??event?.details?.reasonCode),
    })),
    errorCodes,
  };
}

export function createSupportReport({
  dataDir,
  report,
  now = () => new Date(),
  id = () => crypto.randomUUID(),
}) {
  if (process.platform !== 'win32') throw new Error('A geração do pacote ZIP exige Windows.');
  const reportId = id();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reportId)) {
    throw new Error('Identificador de relatório inválido.');
  }
  const root = path.resolve(dataDir, 'support-reports');
  try {
    const existing = fs.lstatSync(root);
    if (!existing.isDirectory() || existing.isSymbolicLink()) throw new Error('Pasta de suporte insegura.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Pasta de suporte insegura.');
  const staging = fs.mkdtempSync(path.join(root, '.' + reportId + '-'));
  if (path.dirname(staging) !== root) throw new Error('Diretório temporário fora da pasta de suporte.');
  const archive = path.join(root, 'desapega-support-' + reportId + '.zip');
  if (fs.existsSync(archive)) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw new Error('Já existe um relatório com esse identificador.');
  }
  try {
    const bundle = { ...report, reportId, generatedAt: now().toISOString() };
    fs.writeFileSync(path.join(staging, 'relatorio.json'), JSON.stringify(bundle, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    fs.writeFileSync(path.join(staging, 'LEIA-ME.txt'),
      'Relatório técnico do Desapega. Não contém sessões, cookies, chaves, conversas, nomes de compradores, números de telefone ou dados de anúncios.\n',
      { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    const command = 'Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($env:DESAPEGA_SUPPORT_SOURCE,$env:DESAPEGA_SUPPORT_ARCHIVE,[System.IO.Compression.CompressionLevel]::Optimal,$false)';
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30000,
      windowsHide: true,
      env: { ...process.env, DESAPEGA_SUPPORT_SOURCE: staging, DESAPEGA_SUPPORT_ARCHIVE: archive },
    });
    const stat = fs.statSync(archive);
    if (!stat.isFile() || stat.size < 22) throw new Error('Arquivo ZIP vazio ou incompleto.');
    const fd = fs.openSync(archive, 'r');
    try {
      const signature = Buffer.alloc(4);
      fs.readSync(fd, signature, 0, signature.length, 0);
      if (signature.toString('hex') !== '504b0304') throw new Error('Assinatura ZIP inválida.');
    } finally {
      fs.closeSync(fd);
    }
    return {
      reportId,
      fileName: path.basename(archive),
      sizeBytes: stat.size,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex').toUpperCase(),
      downloadUrl: '/api/diagnostics/reports/' + reportId,
      includesCredentials: false,
      includesConversations: false,
    };
  } catch (error) {
    if (fs.existsSync(archive)) fs.unlinkSync(archive);
    throw error;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
