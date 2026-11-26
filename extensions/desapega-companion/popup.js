const api = globalThis.browser || globalThis.chrome;
const pill = document.getElementById('status-pill');
const meta = document.getElementById('meta');
const syncBtn = document.getElementById('sync-btn');

function renderState(state) {
  if (!state) {
    pill.textContent = 'Aguardando serviço local';
    return;
  }
  if (state.connected) {
    pill.textContent = `Conectado (${state.transport})`;
    pill.classList.add('ok');
  } else {
    pill.textContent = 'Desconectado do serviço local';
    pill.classList.remove('ok');
  }
  meta.textContent = `Versão ${state.extensionVersion} · Último pulso: ${state.lastHeartbeatAt || 'pendente'}`;
}

api.runtime.sendMessage({ type: 'desapega_get_status' }, (res) => {
  renderState(res?.state);
});

syncBtn?.addEventListener('click', () => {
  syncBtn.disabled = true;
  syncBtn.textContent = 'Sincronizando...';
  api.runtime.sendMessage({ type: 'desapega_sync_now' }, (res) => {
    renderState(res?.state);
    syncBtn.disabled = false;
    syncBtn.textContent = res?.observed?.ok
      ? `Sincronizado (${res.observed.observation?.count ?? 0} campos)`
      : 'Sincronizar página atual agora';
  });
});
