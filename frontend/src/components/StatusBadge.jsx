import React from 'react';

const STATUS_MAP = {
  pronto: { label: 'Pronto', cls: 'badge-success' },
  ok: { label: 'Pronto', cls: 'badge-success' },
  ready: { label: 'Pronto', cls: 'badge-success' },
  connected: { label: 'Conectado', cls: 'badge-success' },
  conectado: { label: 'Conectado', cls: 'badge-success' },
  published: { label: 'Publicado', cls: 'badge-success' },
  approved: { label: 'Aprovado', cls: 'badge-success' },
  done: { label: 'Concluído', cls: 'badge-success' },
  available: { label: 'Disponível', cls: 'badge-success' },

  parcial: { label: 'Parcial', cls: 'badge-warning' },
  warning: { label: 'Atenção', cls: 'badge-warning' },
  homologacao_real: { label: 'Requer homologação real', cls: 'badge-warning' },
  pending: { label: 'Pendente do usuário', cls: 'badge-warning' },
  pendente: { label: 'Pendente do usuário', cls: 'badge-warning' },
  verificando: { label: 'Verificando', cls: 'badge-info' },
  checking: { label: 'Verificando', cls: 'badge-info' },
  preparando: { label: 'Preparando', cls: 'badge-info' },
  connecting: { label: 'Conectando...', cls: 'badge-info' },
  abrindo_navegador: { label: 'Abrindo navegador', cls: 'badge-info' },
  aguardando_usuario: { label: 'Aguardando usuário', cls: 'badge-warning' },
  verificando_sessao: { label: 'Verificando sessão', cls: 'badge-info' },
  draft: { label: 'Rascunho', cls: 'badge-info' },
  prepared: { label: 'Preparado', cls: 'badge-info' },
  paused: { label: 'Pausado', cls: 'badge-warning' },
  assisted: { label: 'Modo assistido', cls: 'badge-warning' },
  qr_ready: { label: 'Aguardando QR/Código', cls: 'badge-warning' },

  nao_iniciado: { label: 'Não iniciado', cls: 'badge-neutral' },
  ignorado: { label: 'Ignorado', cls: 'badge-neutral' },
  skipped: { label: 'Ignorado', cls: 'badge-neutral' },

  indisponivel: { label: 'Indisponível', cls: 'badge-danger' },
  falha: { label: 'Falha', cls: 'badge-danger' },
  falha_recuperavel: { label: 'Falha recuperável', cls: 'badge-warning' },
  impedimento_externo: { label: 'Acesso bloqueado', cls: 'badge-danger' },
  login_pendente: { label: 'Login pendente', cls: 'badge-warning' },
  disconnected: { label: 'Desconectado', cls: 'badge-neutral' },
  error: { label: 'Falha', cls: 'badge-danger' },
  failed: { label: 'Falha', cls: 'badge-danger' },
  rejected: { label: 'Rejeitado', cls: 'badge-danger' },
  sold: { label: 'Vendido', cls: 'badge-neutral' },

  open: { label: 'Aberta', cls: 'badge-info' },
  closed: { label: 'Encerrada', cls: 'badge-neutral' },
  session_expired: { label: 'Sessão expirada', cls: 'badge-warning' },
  session_unverified: { label: 'Sessão a verificar', cls: 'badge-warning' },
  not_connected: { label: 'Não conectado', cls: 'badge-neutral' },
  awaiting_verification: { label: 'Aguardando verificação', cls: 'badge-warning' },
  pairing_ready: { label: 'Aguardando código', cls: 'badge-warning' },
  assisted_required: { label: 'Modo assistido', cls: 'badge-warning' },
  logged_out: { label: 'Desconectado', cls: 'badge-neutral' },
  queued: { label: 'Na fila', cls: 'badge-info' },
  running: { label: 'Em execução', cls: 'badge-info' },
  needs_attention: { label: 'Requer atenção', cls: 'badge-warning' },
  not_implemented: { label: 'Indisponível', cls: 'badge-neutral' },
  verified: { label: 'Verificado', cls: 'badge-success' },
  blocked: { label: 'Bloqueado', cls: 'badge-danger' },
};

export function StatusBadge({ status, label }) {
  const key = String(status || '').toLowerCase();
  const mapped = STATUS_MAP[key] || { label: label || status || '—', cls: 'badge-neutral' };
  return <span className={`badge ${mapped.cls}`}>{label || mapped.label}</span>;
}
