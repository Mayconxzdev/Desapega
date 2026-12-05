import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { now, uid } from '../utils.js';
import { redactSecrets } from '../security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const NATIVE_HOST_NAME = 'br.com.desapega.companion';

function platformForUrl(address) {
  try {
    const u = new URL(address);
    if (u.username || u.password) return null;
    if (u.protocol === 'https:' && !u.port) {
      if (['www.olx.com.br','chat.olx.com.br'].includes(u.hostname)) return 'olx';
      if (u.hostname === 'www.facebook.com' && /^\/marketplace(?:\/|$)/.test(u.pathname)) return 'facebook';
    }
    if (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)) return 'lab';
  } catch {}
  return null;
}

function resolveExistingPath(candidates) {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

export const EXTENSION_DIR = resolveExistingPath([
  path.resolve(__dirname, 'extensions', 'desapega-companion'),
  path.resolve(__dirname, '..', '..', 'extensions', 'desapega-companion'),
]);
export const NATIVE_HOST_SCRIPT = resolveExistingPath([
  path.resolve(__dirname, 'native-messaging-host.mjs'),
  path.resolve(__dirname, '..', 'integrations', 'native-messaging-host.mjs'),
]);

/**
 * Gerenciador da extensão WebExtension própria (Chrome, Edge e Firefox MV3)
 * e dos manifestos de Native Messaging integrados ao serviço local.
 */
export class ExtensionBridgeManager {
  constructor({ dataDir, eventHub = null, capabilityRegistry = null, clock = Date.now, bridgeToken = null } = {}) {
    this.dataDir = dataDir ? path.resolve(dataDir) : null;
    this.eventHub = eventHub;
    this.capabilityRegistry = capabilityRegistry;
    this.clock = clock;
    this.bridgeToken = bridgeToken || randomBytes(24).toString('hex');
    this.clients = new Map();
    this.pendingCommands = new Map();
    this.pendingResolvers = new Map();
    this.recentEvents = [];
  }

  validateToken(providedToken) {
    if (!providedToken) return true; // Localhost loopback já validado pelo middleware isLocalRequest; token reforça autenticação quando configurado.
    const a = Buffer.from(String(providedToken), 'utf8');
    const b = Buffer.from(this.bridgeToken, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  buildNativeHostManifests({ chromeExtensionIds = [], firefoxExtensionId = 'companion@desapega.local', hostLauncherPath = null } = {}) {
    const launcher = hostLauncherPath || path.join(this.dataDir || EXTENSION_DIR, 'native-messaging', 'desapega-native-host.cmd');
    const allowedOrigins = chromeExtensionIds
      .filter((id) => /^[a-p]{32}$/.test(String(id || '')))
      .map((id) => `chrome-extension://${id}/`);

    if (allowedOrigins.length === 0) throw new Error('ID real da extensão Companion obrigatório.');
    const chromiumManifest = {
      name: NATIVE_HOST_NAME,
      description: 'Desapega Hybrid Native Messaging Host (Chrome/Edge)',
      path: launcher,
      type: 'stdio',
      allowed_origins: allowedOrigins,
    };

    const firefoxManifest = {
      name: NATIVE_HOST_NAME,
      description: 'Desapega Hybrid Native Messaging Host (Firefox)',
      path: launcher,
      type: 'stdio',
      allowed_extensions: [firefoxExtensionId],
    };

    return {
      hostName: NATIVE_HOST_NAME,
      launcherPath: launcher,
      hostScriptPath: NATIVE_HOST_SCRIPT,
      extensionDir: EXTENSION_DIR,
      chromiumManifest,
      firefoxManifest,
      windowsRegistryKeys: {
        brave: `HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
        chrome: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
        edge: `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
        firefox: `HKCU\\Software\\Mozilla\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
      },
    };
  }

  materializeNativeHostFiles({ chromeExtensionIds = [] } = {}) {
    if (!this.dataDir) throw new Error('dataDir é obrigatório para materializar manifestos Native Messaging.');
    if (!Array.isArray(chromeExtensionIds) || !chromeExtensionIds.some(id => /^[a-p]{32}$/.test(String(id || '')))) {
      throw new Error('ID real da extensão Companion obrigatório.');
    }
    const dir = path.join(this.dataDir, 'native-messaging');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

    const launcherPath = path.join(dir, 'desapega-native-host.cmd');
    const cmdContent = `@echo off\r\n"${process.execPath}" "${NATIVE_HOST_SCRIPT}"\r\n`;
    fs.writeFileSync(launcherPath, cmdContent, { encoding: 'utf8', mode: 0o700 });

    const manifests = this.buildNativeHostManifests({ chromeExtensionIds, hostLauncherPath: launcherPath });
    const chromiumPath = path.join(dir, `${NATIVE_HOST_NAME}.chromium.json`);
    const firefoxPath = path.join(dir, `${NATIVE_HOST_NAME}.firefox.json`);
    fs.writeFileSync(chromiumPath, JSON.stringify(manifests.chromiumManifest, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(firefoxPath, JSON.stringify(manifests.firefoxManifest, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });

    return {
      ...manifests,
      chromiumManifestPath: chromiumPath,
      firefoxManifestPath: firefoxPath,
    };
  }

  recordHeartbeat(envelope = {}) {
    const clientId = String(envelope.clientId || `ext-${uid()}`);
    const transport = envelope.transport === 'native_messaging' ? 'native_messaging' : 'loopback_http';
    const marketplaceTabs = Array.isArray(envelope.payload?.marketplaceTabs)
      ? envelope.payload.marketplaceTabs.slice(0, 20)
      : [];
    const entry = {
      clientId,
      transport,
      extensionVersion: String(envelope.extensionVersion || '0.2.1'),
      extensionId: /^[a-p]{32}$/.test(String(envelope.extensionId||''))?String(envelope.extensionId):null,
      marketplaceTabs,
      lastSeenMs: this.clock(),
      lastSeenAt: now(),
    };
    this.clients.set(clientId, entry);

    if (this.capabilityRegistry) {
      this.capabilityRegistry.updateHealth('webextension-companion', {
        health: 'healthy',
        qualificationScope: 'fixture',
      });
    }

    const queued = this.dequeueCommands(clientId);
    return {
      ok: true,
      client: entry,
      pendingCommands: queued,
    };
  }

  enqueueCommand(clientId, command) {
    const cmd = {
      id: `cmd-${uid()}`,
      kind: String(command?.kind || 'observe_fields'),
      platform: command?.platform ?? null,
      css: command?.css ?? null,
      value: command?.value ?? null,
      fields: command?.fields ?? null,
      threadId: command?.threadId ?? null,
      text: command?.text ?? null,
      listingUrl: command?.listingUrl ?? null,
      commitApproved: command?.commitApproved === true,
      createdAt: now(),
      expiresAtMs: this.clock() + 30_000,
    };
    const list = this.pendingCommands.get(clientId) || [];
    list.push(cmd);
    this.pendingCommands.set(clientId, list.slice(-20));
    return cmd;
  }

  _selectActiveClient({ platform = null, clientId = null } = {}) {
    const active = this.activeClients();
    if (active.length === 0) return null;
    const matching = active.filter(c => (!clientId || c.clientId === clientId) &&
      (!platform || c.marketplaceTabs?.some(t => platformForUrl(t.url) === platform)));
    return matching.length === 1 ? matching[0] : null;
  }

  executeCommandAndWait(command, { platform = null, clientId = null, timeoutMs = 8000 } = {}) {
    const targetClient = this._selectActiveClient({ platform, clientId });
    if (!targetClient) {
      return Promise.reject(
        Object.assign(new Error('Nenhum cliente da extensão Desapega Companion conectado.'), {
          errorClass: 'dependency_unhealthy',
        }),
      );
    }

    const cmd = this.enqueueCommand(targetClient.clientId, { ...command, platform: command?.platform ?? platform });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingResolvers.delete(cmd.id);
        const queued = this.pendingCommands.get(targetClient.clientId) || [];
        this.pendingCommands.set(targetClient.clientId, queued.filter(item => item.id !== cmd.id));
        reject(
          Object.assign(new Error(`Timeout aguardando resposta da extensão para comando '${cmd.kind}'.`), {
            errorClass: 'dependency_unhealthy',
          }),
        );
      }, Math.max(100, timeoutMs));
      timer.unref?.();

      this.pendingResolvers.set(cmd.id, { resolve, reject, timer, clientId: targetClient.clientId, platform: cmd.platform });
    });
  }

  async executeTransportOperation(operation, { platform = 'lab', context = {}, timeoutMs = 8000 } = {}) {
    if (operation === 'readInbox') {
      return this.executeCommandAndWait({ kind: 'read_inbox', platform }, { platform, timeoutMs });
    }
    if (operation === 'publish') {
      const fields = context.fields ?? context.draft ?? {};
      const prep = await this.executeCommandAndWait(
        { kind: 'fill_publish_form', platform, fields },
        { platform, timeoutMs },
      );
      if (!prep?.verified) {
        throw Object.assign(new Error('Preenchimento via extensão não confirmado pelo readback.'), {
          errorClass: 'dependency_unhealthy',
        });
      }
      // Filling a form is not an externally committed publication.
      return { ...prep, status: 'assisted_required', reason: 'Formulário preparado; publicação externa ainda não comprovada.' };
    }
    if (operation === 'sendMessage') {
      if (platform !== 'lab') return { status: 'assisted_required', reason: 'Identidade da conversa e eco externo ainda não qualificados na extensão.' };
      if (typeof context.beforeCommit === 'function') {
        await context.beforeCommit();
      }
      return this.executeCommandAndWait(
        {
          kind: 'send_message',
          platform,
          threadId: context.threadId ?? null,
          text: String(context.text ?? ''),
          commitApproved: context.commitApproved === true,
        },
        { platform, timeoutMs },
      );
    }
    if (operation === 'editListing' || operation === 'updateAvailability') {
      return { status: 'assisted_required', reason: 'Mutação externa ainda não implementada neste transporte.' };
    }
    if (operation === 'verify') {
      return this.executeCommandAndWait(
        { kind: 'verify_listing', platform, listingUrl: context.listingUrl ?? null },
        { platform, timeoutMs },
      );
    }
    throw Object.assign(new Error(`Operação não suportada pela extensão: ${operation}`), {
      errorClass: 'dependency_unhealthy',
    });
  }

  dequeueCommands(clientId) {
    const list = this.pendingCommands.get(clientId) || [];
    const nowMs = this.clock();
    const valid = list.filter((c) => c.expiresAtMs > nowMs);
    this.pendingCommands.delete(clientId);
    return valid;
  }

  ingestExtensionEvent(envelope = {}) {
    const payload = envelope.payload && typeof envelope.payload === 'object' ? envelope.payload : envelope;
    const sanitized = redactSecrets(payload);
    const eventType = String(sanitized.eventType || envelope.type || 'ExtensionEvent');
    const platform = ['olx', 'facebook', 'lab'].includes(sanitized.platform) ? sanitized.platform : 'lab';

    if (eventType === 'command_result' && sanitized.commandId && this.pendingResolvers.has(sanitized.commandId)) {
      const entry = this.pendingResolvers.get(sanitized.commandId);
      if (entry.clientId !== String(envelope.clientId || '') || (entry.platform && entry.platform !== sanitized.platform)) {
        return { ok: false, reason: 'command_result_scope_mismatch' };
      }
      this.pendingResolvers.delete(sanitized.commandId);
      clearTimeout(entry.timer);
      const response = sanitized.response ?? null;
      if (response?.reason === 'external_restriction') {
        entry.reject(
          Object.assign(new Error(`Restrição externa detectada pela extensão: ${response.detail || 'desafio'}`), {
            errorClass: 'external_restriction',
          }),
        );
      } else if (!response || response.ok !== true) {
        entry.reject(
          Object.assign(new Error(`Extensão recusou comando '${sanitized.commandId}': ${response?.reason || 'falha'}`), {
            errorClass: 'dependency_unhealthy',
          }),
        );
      } else {
        entry.resolve(response);
      }
    }

    const record = {
      id: `extevt-${uid()}`,
      clientId: String(envelope.clientId || 'unknown'),
      transport: envelope.transport === 'native_messaging' ? 'native_messaging' : 'loopback_http',
      eventType,
      platform,
      restricted: Boolean(sanitized.restricted),
      receivedAt: now(),
      payload: sanitized,
    };
    this.recentEvents.push(record);
    if (this.recentEvents.length > 50) this.recentEvents.shift();

    let hubResult = null;
    if (this.eventHub) {
      hubResult = this.eventHub.ingest({
        source: 'webextension',
        dependencyGroup: 'browser-extension-native',
        eventType,
        platform,
        idempotencyKey: sanitized.idempotencyKey || `${record.clientId}:${eventType}:${sanitized.url || ''}:${Math.floor(this.clock() / 2000)}`,
        payload: sanitized,
      });
    }

    return { ok: true, event: record, hub: hubResult };
  }

  activeClients(ttlMs = 120_000) {
    const cutoff = this.clock() - ttlMs;
    return [...this.clients.values()].filter((c) => c.lastSeenMs >= cutoff);
  }

  status() {
    const active = this.activeClients();
    const extensionFilesPresent =
      fs.existsSync(path.join(EXTENSION_DIR, 'manifest.json')) &&
      fs.existsSync(path.join(EXTENSION_DIR, 'manifest.firefox.json')) &&
      fs.existsSync(path.join(EXTENSION_DIR, 'background.js')) &&
      fs.existsSync(path.join(EXTENSION_DIR, 'content.js'));

    const hostDir=this.dataDir?path.join(this.dataDir,'native-messaging'):null;
    let hasAllowedExtensionId=false;
    try{
      const manifest=JSON.parse(fs.readFileSync(path.join(hostDir,NATIVE_HOST_NAME+'.chromium.json'),'utf8'));
      hasAllowedExtensionId=Array.isArray(manifest.allowed_origins)&&manifest.allowed_origins.length>0&&
        manifest.allowed_origins.every(origin=>new RegExp('^chrome-extension://[a-p]{32}/$').test(origin)&&
          origin!=='chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/');
    }catch{}
    const nativeHostFilesPrepared=Boolean(hostDir&&hasAllowedExtensionId&&
      fs.existsSync(path.join(hostDir,'desapega-native-host.cmd'))&&
      ['chromium','chrome','edge','brave'].some(browser=>
        fs.existsSync(path.join(hostDir,NATIVE_HOST_NAME+'.'+browser+'.json'))));
    return {
      hostName: NATIVE_HOST_NAME,
      extensionDir: EXTENSION_DIR,
      nativeHostScript: NATIVE_HOST_SCRIPT,
      extensionFilesPresent,
      nativeHostFilesPrepared,
      browsersSupported: ['chrome', 'edge', 'firefox'],
      connected: active.length > 0,
      activeClients: active,
      recentEvents: this.recentEvents.slice(-15),
    };
  }
}
