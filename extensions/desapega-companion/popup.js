const api = globalThis.browser || globalThis.chrome;
const pill = document.getElementById('status-pill');
const meta = document.getElementById('meta');

api.runtime.sendMessage({ type: 'desapega_get_status' }, (res) => {
  const state = res?.state;
  if (!state) {
    pill.textContent = 'Aguardando serviço local';
    return;
  }
  if (state.connected) {
    pill.textContent = `Conectado (${state.transport})`;
    pill.classList.add('ok');
  } else {
    pill.textContent = 'Desconectado do serviço local';
  }
  meta.textContent = `Versão ${state.extensionVersion} · Último pulso: ${state.lastHeartbeatAt || 'pendente'}`;
});
