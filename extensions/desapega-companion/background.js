const api = globalThis.browser || globalThis.chrome;
const NATIVE_HOST_NAME = 'br.com.desapega.companion';
const DEFAULT_LOCAL_URL = 'http://127.0.0.1:4177';
const ALARM_HEARTBEAT = 'desapega-companion-heartbeat';

let nativePort = null;
let bridgeState = {
  connected: false,
  transport: 'disconnected',
  lastHeartbeatAt: null,
  lastEventAt: null,
  lastError: null,
  extensionVersion: '0.2.1',
};

async function getConfig() {
  try {
    const stored = await api.storage.local.get(['localBaseUrl', 'bridgeToken', 'clientId']);
    let clientId = stored.clientId;
    if (!clientId) {
      clientId = `ext-${crypto.randomUUID()}`;
      await api.storage.local.set({ clientId });
    }
    return {
      localBaseUrl: stored.localBaseUrl || DEFAULT_LOCAL_URL,
      bridgeToken: stored.bridgeToken || '',
      clientId,
    };
  } catch {
    return {
      localBaseUrl: DEFAULT_LOCAL_URL,
      bridgeToken: '',
      clientId: 'ext-ephemeral',
    };
  }
}

function connectNativeHost() {
  if (nativePort) return nativePort;
  if (!api?.runtime?.connectNative) return null;
  try {
    const port = api.runtime.connectNative(NATIVE_HOST_NAME);
    port.onMessage.addListener((message) => {
      handleHostMessage(message).catch(() => {});
    });
    port.onDisconnect.addListener(() => {
      nativePort = null;
      if (bridgeState.transport === 'native_messaging') {
        bridgeState.connected = false;
        bridgeState.transport = 'loopback_fallback';
      }
    });
    nativePort = port;
    // Um port aberto ainda NÃO prova que o serviço local aceitou o handshake.
    bridgeState.connected = false;
    bridgeState.transport = 'native_messaging';
    return port;
  } catch (err) {
    bridgeState.lastError = String(err?.message || err);
    return null;
  }
}

async function sendViaLoopback(endpoint, payload) {
  const cfg = await getConfig();
  const headers = { 'content-type': 'application/json' };
  if (cfg.bridgeToken) headers['x-desapega-extension-token'] = cfg.bridgeToken;
  const response = await fetch(`${cfg.localBaseUrl}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...payload, extensionId:api.runtime.id, clientId: cfg.clientId }),
  });
  if (!response.ok) {
    throw new Error(`Loopback HTTP ${response.status}`);
  }
  bridgeState.connected = true;
  if (bridgeState.transport !== 'native_messaging') {
    bridgeState.transport = 'loopback_http';
  }
  bridgeState.lastError = null;
  return response.json();
}

async function dispatchToLocalCore(type, payload) {
  const cfg = await getConfig();
  const envelope = {
    type,
    clientId: cfg.clientId,
    extensionVersion: bridgeState.extensionVersion,
    extensionId: api.runtime.id,
    sentAt: new Date().toISOString(),
    payload,
  };

  const port = connectNativeHost();
  if (port) {
    try {
      port.postMessage(envelope);
      bridgeState.lastEventAt = envelope.sentAt;
      return { ok: true, transport: 'native_messaging' };
    } catch {
      nativePort = null;
    }
  }

  const endpoint = type === 'heartbeat' ? '/api/extension/heartbeat' : '/api/extension/event';
  const result = await sendViaLoopback(endpoint, envelope);
  bridgeState.lastEventAt = envelope.sentAt;
  return { ok: true, transport: 'loopback_http', result };
}

function platformForUrl(address) {
  try {
    const u = new URL(address);
    if (u.username || u.password) return null;
    if (u.protocol === 'https:' && !u.port) {
      if (['www.olx.com.br','chat.olx.com.br'].includes(u.hostname)) return 'olx';
      if (u.hostname === 'www.facebook.com' && /^\/marketplace(?:\/|$)/.test(u.pathname)) return 'facebook';
    }
    if (u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname)) return 'lab';
  } catch {}
  return null;
}

async function findTargetTab(platform) {
  const allTabs = await api.tabs.query({});
  const candidates = allTabs.filter(t => t.id != null && platformForUrl(t.url) &&
    (!platform || platformForUrl(t.url) === platform));
  // Never guess between multiple tabs when executing a platform-scoped command.
  if (platform) return candidates.length === 1 ? candidates[0] : null;
  return candidates.find(t => t.active) || (candidates.length === 1 ? candidates[0] : null);
}

async function handleHostMessage(message) {
  if (!message || typeof message !== 'object') return;
  // The native host returns the server's heartbeat body inside an ACK.
  // Without consuming it, the server dequeues commands that never reach a tab.
  if (message.type === 'heartbeat_ack') {
    if (message.ok === true) {
      bridgeState.connected = true;
      bridgeState.transport = 'native_messaging';
      bridgeState.lastHeartbeatAt = new Date().toISOString();
      bridgeState.lastError = null;
      await processPendingServerCommands(message.server);
    } else {
      const port = nativePort;
      nativePort = null;
      try { port?.disconnect(); } catch {}
      bridgeState.transport = 'loopback_fallback';
      const tabs = await api.tabs.query({});
      const marketplaceTabs = tabs.filter(t => platformForUrl(t.url))
        .map(t => ({ tabId: t.id, url: t.url.split('?')[0], active: Boolean(t.active) }));
      const result = await sendViaLoopback('/api/extension/heartbeat', {
        type: 'heartbeat', extensionVersion: bridgeState.extensionVersion, payload: { marketplaceTabs },
      });
      await processPendingServerCommands(result);
    }
    return;
  }
  if (message.type === 'execute_tab_command' && message.command) {
    if (Number.isFinite(message.command.expiresAtMs) && message.command.expiresAtMs <= Date.now()) {
      await dispatchToLocalCore('command_result', {
        commandId: message.command.id, platform: message.command.platform,
        response: { ok: false, reason: 'command_expired' },
      });
      return;
    }
    const targetTab = await findTargetTab(message.command.platform);
    if (!targetTab?.id) {
      await dispatchToLocalCore('command_result', {
        commandId: message.command.id,
        platform: message.command.platform,
        response: { ok: false, reason: 'no_matching_tab' },
      });
      return;
    }
    let response;
    try {
      response = await api.tabs.sendMessage(targetTab.id, {
        type: 'desapega_execute_command',
        command: message.command,
      });
    } catch {
      response = { ok: false, reason: 'target_tab_unavailable' };
    }
    await dispatchToLocalCore('command_result', {
      commandId: message.command.id,
      platform: message.command.platform,
      response,
    });
  }
}

async function processPendingServerCommands(result) {
  const list = result?.pendingCommands;
  if (!Array.isArray(list) || list.length === 0) return;
  for (const command of list) {
    await handleHostMessage({ type: 'execute_tab_command', command }).catch(() => {});
  }
}

async function sendHeartbeat() {
  try {
    const tabs = await api.tabs.query({});
    const marketplaceTabs = tabs
      .filter((t) => platformForUrl(t.url))
      .map((t) => ({
        tabId: t.id,
        url: t.url.split('?')[0],
        active: Boolean(t.active),
      }));
    const dispatched = await dispatchToLocalCore('heartbeat', { marketplaceTabs });
    await processPendingServerCommands(dispatched?.result);
    bridgeState.lastHeartbeatAt = new Date().toISOString();
  } catch (err) {
    bridgeState.connected = false;
    bridgeState.lastError = String(err?.message || err);
  }
}

api.runtime.onInstalled.addListener(() => {
  api.alarms.create(ALARM_HEARTBEAT, { periodInMinutes: 1 });
  sendHeartbeat().catch(() => {});
});

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_HEARTBEAT) {
    sendHeartbeat().catch(() => {});
  }
});

// Polling leve enquanto o service worker estiver ativo (complemento ao alarme de 1 min)
setInterval(() => {
  sendHeartbeat().catch(() => {});
}, 5000);

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  if (message.type === 'desapega_get_status') {
    sendResponse({ ok: true, state: bridgeState });
    return false;
  }
  if (message.type === 'desapega_sync_now') {
    (async () => {
      await sendHeartbeat();
      const targetTab = await findTargetTab(message.platform || null);
      if (!targetTab?.id) return { ok: true, state: bridgeState, observed: null };
      const obs = await api.tabs
        .sendMessage(targetTab.id, { type: 'desapega_execute_command', command: { kind: 'observe_fields' } })
        .catch(() => null);
      if (obs?.ok && obs?.observation) {
        await dispatchToLocalCore('page_event', {
          eventType: 'MarketplaceDomLearned',
          platform: targetTab.url?.includes('olx.com.br')
            ? 'olx'
            : targetTab.url?.includes('facebook.com/marketplace')
              ? 'facebook'
              : 'lab',
          url: String(targetTab.url || '').split('?')[0],
          fieldCount: obs.observation.count,
          fields: obs.observation.fields?.slice(0, 40) || [],
        });
      }
      return { ok: true, state: bridgeState, observed: obs };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  if (message.type === 'desapega_page_event') {
    if(message.payload?.eventType==='InboxChangedHint'){
      const p=message.payload;
      let page;try{page=new URL(sender?.url||sender?.tab?.url||'');}catch{sendResponse({ok:false});return false;}
      const expected=page.protocol==='https:'&&page.hostname==='chat.olx.com.br'&&page.pathname==='/'?'https://chat.olx.com.br/':page.protocol==='https:'&&page.hostname==='www.facebook.com'&&/^\/marketplace\/inbox\/?$/.test(page.pathname)?'https://www.facebook.com/marketplace/inbox':null;
      if(sender?.frameId!==0||page.port||page.username||page.password||p.restricted!==false||!expected||p.url!==expected||p.platform!==(page.hostname==='chat.olx.com.br'?'olx':'facebook')){sendResponse({ok:false});return false;}
      // Use the configured authenticated loopback route; unconfigured installs keep polling.
      getConfig().then(cfg=>{if(!cfg.bridgeToken)return {ok:false,reason:'hint_token_missing'};return sendViaLoopback('/api/extension/event',{type:'page_event',payload:{eventType:'InboxChangedHint',platform:p.platform,url:expected,restricted:false,tabId:sender.tab?.id??null}});}).then(sendResponse).catch(()=>sendResponse({ok:false}));
      return true;
    }
    dispatchToLocalCore('page_event', {
      ...message.payload,
      tabId: sender?.tab?.id ?? null,
    })
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  return false;
});
