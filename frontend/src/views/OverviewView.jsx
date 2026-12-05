import React, { useEffect,useState } from 'react';
import { Pause, Play, RefreshCw, AlertTriangle } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

const JOB_KIND_LABELS = {
  'prepare-listing': 'Preparar anúncio',
  'publish-listing': 'Publicar anúncio',
  'sync-inbox': 'Sincronizar caixa de entrada',
  'reply-buyer': 'Responder comprador',
  'update-listing': 'Atualizar anúncio',
  'edit-listing': 'Editar anúncio',
};

export function OverviewView({ data, onRefresh, onOpenWizard, onNavigate }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [metrics,setMetrics]=useState(null);
  useEffect(()=>{let active=true;api.getCooperativeStatus().then(s=>{if(active)setMetrics(s?.commercialMetrics??null)}).catch(()=>{});return()=>{active=false;}},[]);

  const products = data?.products || [];
  const listings = data?.listings || [];
  const jobs = data?.jobs || [];
  const accounts = data?.accounts || [];
  const approvals = data?.approvals || [];
  const conversations = data?.conversations || [];
  const workerPaused = Boolean(data?.worker?.paused ?? data?.workerPaused);
  const waStatus = data?.whatsapp?.status || 'disconnected';

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const publishedListings = listings.filter((l) => l.status === 'published');
  const draftListings = listings.filter((l) => l.status === 'draft' || l.status === 'prepared');

  async function toggleWorker() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      if (workerPaused) {
        await api.resumeWorker();
        setMsg('Automação retomada.');
      } else {
        await api.pauseWorker();
        setMsg('Automação pausada.');
      }
      await onRefresh();
    } catch (e) {
      setErr(e.message || 'Falha ao alterar estado da automação.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunQueue() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const results = await api.runJobs();
      const count = Array.isArray(results) ? results.length : 0;
      setMsg(count > 0 ? `Fila processada: ${count} tarefa(s) executada(s).` : 'Fila verificada: nenhuma tarefa pendente.');
      await onRefresh();
    } catch (e) {
      setErr(e.message || 'Não foi possível executar a fila.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshClick() {
    setBusy(true);
    setErr('');
    try {
      await onRefresh();
      const fresh=await api.getCooperativeStatus();setMetrics(fresh?.commercialMetrics??null);
    } catch (e) {
      setErr(e.message || 'Falha ao atualizar painel.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {err && <div className="alert alert-danger" role="alert">{err}</div>}
      {msg && <div className="alert alert-info" role="status">{msg}</div>}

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
          <button className="btn" type="button" onClick={onOpenWizard}>Assistente inicial</button>
          <button className="btn" type="button" disabled={busy} onClick={handleRunQueue}>Executar fila agora</button>
          <button className={`btn ${workerPaused ? 'btn-primary' : 'btn-warning'}`} type="button" disabled={busy} onClick={toggleWorker}>
            {workerPaused ? <><Play size={15} aria-hidden="true" /> Retomar automação</> : <><Pause size={15} aria-hidden="true" /> Pausar automação</>}
          </button>
          <button className="btn" type="button" disabled={busy} onClick={handleRefreshClick} aria-label="Atualizar painel" title="Atualizar painel">
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid-4">
        <div className="card">
          <div className="kpi-label">Celulares cadastrados</div>
          <div className="kpi-value">{products.length}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Anúncios publicados / rascunhos</div>
          <div className="kpi-value">{publishedListings.length}</div>
          <div className="muted" style={{ fontSize: 12 }}>
            {publishedListings.length} publicado(s) • {draftListings.length} rascunho(s)
          </div>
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

      <details className="card stack" aria-label="Indicadores de confiabilidade">
        <summary>Saúde e confiabilidade da automação</summary>
        {metrics ? <div className="grid-3">
          {[
           ['Publicações verificadas',metrics.publish_success_rate?.value===null?'Sem amostra':metrics.publish_success_rate.value+'%'],
           ['Tempo até resposta',metrics.reply_p95?.ms===null?'Sem amostra':(metrics.reply_p95.ms/1000).toFixed(1)+' s (p95)'],
           ['Respostas corrigidas',metrics.guard_reject_rate?.value===null?'Sem amostra':metrics.guard_reject_rate.value+'%'],
           ['Cota texto',metrics.quota_burn_pct?.openrouter?.value===null?'Não conectada':metrics.quota_burn_pct.openrouter.value+'%'],
           ['Cota áudio',metrics.quota_burn_pct?.groq?.value===null?'Não conectada':metrics.quota_burn_pct.groq.value+'%'],
           ['Rascunho após sucesso',metrics.draft_leak?.value===null?'Sem observação':String(metrics.draft_leak.value)],
           ['Venda marcada por engano',metrics.false_sale_rate?.value===null?'Sem amostra':metrics.false_sale_rate.value+'%'],
           ['Autonomia',metrics.autonomy_level??'A0']
          ].map(([name,value])=><div className="card" key={name}><div className="kpi-label">{name}</div><div className="kpi-value" style={{fontSize:18}}>{value}</div></div>)}
        </div> : <p className="muted">Os indicadores aparecem quando o sistema reunir evidências.</p>}
        <p className="muted" style={{fontSize:12}}>Últimos 30 dias. Valores sem amostra não são tratados como sucesso. Tempo de resposta é medido da criação da tarefa à confirmação. Não inclui dados de compradores.</p>
      </details>

      {pendingApprovals.length > 0 && (
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <h3 className="card-title row"><AlertTriangle size={16} color="#b45309" aria-hidden="true" /> Pendências aguardando sua decisão</h3>
            <button className="btn btn-sm" type="button" onClick={() => onNavigate('conversas')}>Ver em Conversas</button>
          </div>
          {pendingApprovals.slice(0, 4).map((ap) => (
            <div key={ap.id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div>
                <strong>{ap.summary}</strong>
                <div className="muted" style={{ fontSize: 12 }}>{formatDateTime(ap.createdAt ?? ap.created_at)}</div>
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
            <button className="btn btn-sm" type="button" onClick={() => onNavigate('configuracoes')}>Gerenciar</button>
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
            <button className="btn btn-sm" type="button" onClick={() => onNavigate('atividade')}>Ver atividade</button>
          </div>
          {jobs.length === 0 ? (
            <div className="muted">Nenhuma tarefa na fila.</div>
          ) : (
            jobs.slice(0, 5).map((j) => {
              const kind = j.kind ?? j.type;
              const kindLabel = JOB_KIND_LABELS[kind] || kind || 'Tarefa';
              return (
                <div key={j.id} className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                  <span>{kindLabel} ({String(j.platform || '').toUpperCase()})</span>
                  <StatusBadge status={j.status} />
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
