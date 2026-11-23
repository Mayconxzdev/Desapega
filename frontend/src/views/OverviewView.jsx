import React from 'react';
import { Pause, Play, RefreshCw, AlertTriangle } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function OverviewView({ data, onRefresh, onOpenWizard, onNavigate }) {
  const products = data?.products || [];
  const listings = data?.listings || [];
  const jobs = data?.jobs || [];
  const accounts = data?.accounts || [];
  const approvals = data?.approvals || [];
  const conversations = data?.conversations || [];
  const workerPaused = Boolean(data?.worker?.paused ?? data?.workerPaused);
  const waStatus = data?.whatsapp?.status || 'disconnected';

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const activeListings = listings.filter((l) => l.status === 'published' || l.status === 'draft');

  async function toggleWorker() {
    if (workerPaused) await api.resumeWorker();
    else await api.pauseWorker();
    await onRefresh();
  }

  async function handleRunQueue() {
    await api.runJobs();
    await onRefresh();
  }

  return (
    <div className="stack">
      <div className="card row" style={{ justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            Estado da operação: {workerPaused ? 'Pausada pelo usuário' : 'Ativa em segundo plano'}
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Modo de publicação: {data?.livePublishingEnabled ? 'Publicação real habilitada' : 'Rascunho seguro (requer homologação)'}
          </div>
        </div>
        <div className="row">
          <button className="btn" onClick={onOpenWizard}>Assistente inicial</button>
          <button className="btn" onClick={handleRunQueue}>Executar fila agora</button>
          <button className={`btn ${workerPaused ? 'btn-primary' : 'btn-warning'}`} onClick={toggleWorker}>
            {workerPaused ? <><Play size={15} /> Retomar automação</> : <><Pause size={15} /> Pausar automação</>}
          </button>
          <button className="btn" onClick={onRefresh}><RefreshCw size={15} /></button>
        </div>
      </div>

      <div className="grid-4">
        <div className="card">
          <div className="kpi-label">Celulares cadastrados</div>
          <div className="kpi-value">{products.length}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Anúncios (OLX / FB)</div>
          <div className="kpi-value">{activeListings.length}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Conversas ativas</div>
          <div className="kpi-value">{conversations.length}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Aprovações pendentes</div>
          <div className="kpi-value" style={{ color: pendingApprovals.length ? 'var(--warning)' : 'inherit' }}>
            {pendingApprovals.length}
          </div>
        </div>
      </div>

      {pendingApprovals.length > 0 && (
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <h3 className="card-title row"><AlertTriangle size={16} color="#b45309" /> Pendências aguardando sua decisão</h3>
            <button className="btn btn-sm" onClick={() => onNavigate('conversas')}>Ver em Conversas</button>
          </div>
          {pendingApprovals.slice(0, 4).map((ap) => (
            <div key={ap.id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div>
                <strong>{ap.summary}</strong>
                <div className="muted" style={{ fontSize: 12 }}>{formatDateTime(ap.created_at)}</div>
              </div>
              <StatusBadge status={ap.status} />
            </div>
          ))}
        </div>
      )}

      <div className="grid-2">
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <h3 className="card-title">Conexões</h3>
            <button className="btn btn-sm" onClick={() => onNavigate('configuracoes')}>Gerenciar</button>
          </div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>OLX Brasil</span>
            <StatusBadge status={accounts.find((a) => a.platform === 'olx')?.status || 'disconnected'} />
          </div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>Facebook Marketplace</span>
            <StatusBadge status={accounts.find((a) => a.platform === 'facebook')?.status || 'disconnected'} />
          </div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>WhatsApp</span>
            <StatusBadge status={waStatus} />
          </div>
        </div>

        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <h3 className="card-title">Fila recente</h3>
            <button className="btn btn-sm" onClick={() => onNavigate('atividade')}>Ver atividade</button>
          </div>
          {jobs.length === 0 ? (
            <div className="muted">Nenhuma tarefa na fila.</div>
          ) : (
            jobs.slice(0, 5).map((j) => (
              <div key={j.id} className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                <span>{j.type} ({j.platform})</span>
                <StatusBadge status={j.status} />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
