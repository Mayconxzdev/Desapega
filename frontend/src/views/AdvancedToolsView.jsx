import React, { useEffect, useState } from 'react';
import { Play, Square, CheckCircle, RotateCcw, Wrench, Cpu } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { LabIntegrationsPanel } from '../components/LabIntegrationsPanel.jsx';

export function AdvancedToolsView({ data, onRefresh }) {
  const [platform, setPlatform] = useState('lab');
  const [operation, setOperation] = useState('publish');
  const [diag, setDiag] = useState(null);
  const [aiModels, setAiModels] = useState(null);
  const [evalResult, setEvalResult] = useState(null);
  const [capabilities, setCapabilities] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api.aiModels().then((res) => { if (res) setAiModels(res); }).catch(() => {});
    api.capabilities().then((res) => { if (res) setCapabilities(res); }).catch(() => {});
  }, []);

  const skills = data?.skills || [];
  const activeSessions = data?.teachSessions || [];

  async function handleTeachStart() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await api.teachStart(platform, operation);
      setMsg('Gravação iniciada na janela do navegador. Execute os passos desejados e clique em Parar.');
      await onRefresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTeachStop(runId) {
    setBusy(true);
    setErr('');
    try {
      await api.teachStop(runId);
      setMsg('Gravação encerrada e procedimento salvo como rascunho.');
      await onRefresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunDiag() {
    setBusy(true);
    setErr('');
    try {
      const res = await api.runDiagnostics();
      setDiag(res);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {err && <div className="alert alert-danger">{err}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 className="card-title">Teach Studio — Ensinar novo procedimento</h3>
            <div className="muted" style={{ fontSize: 12 }}>
              Grave uma demonstração no navegador (senhas e dados sensíveis são filtrados automaticamente).
            </div>
          </div>
          <div className="row">
            <select className="select" style={{ width: 140 }} value={platform} onChange={(e) => setPlatform(e.target.value)}>
              <option value="lab">Lab Local</option>
              <option value="olx">OLX</option>
              <option value="facebook">Facebook</option>
            </select>
            <select className="select" style={{ width: 160 }} value={operation} onChange={(e) => setOperation(e.target.value)}>
              <option value="publish">Publicar anúncio</option>
              <option value="edit">Editar anúncio</option>
              <option value="reply">Responder chat</option>
            </select>
            <button className="btn btn-primary" disabled={busy} onClick={handleTeachStart}>
              <Play size={14} /> Iniciar gravação
            </button>
          </div>
        </div>

        {activeSessions.length > 0 && (
          <div className="alert alert-warning row" style={{ justifyContent: 'space-between' }}>
            <span>Gravação em andamento ({activeSessions[0].platform} / {activeSessions[0].operation})</span>
            <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => handleTeachStop(activeSessions[0].runId)}>
              <Square size={13} /> Parar e salvar
            </button>
          </div>
        )}
      </div>

      <LabIntegrationsPanel skills={skills} onRefresh={onRefresh}/>

      <div className="card stack">
        <h3 className="card-title">Procedimentos Aprendidos ({skills.length})</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Plataforma</th>
                <th>Operação</th>
                <th>Versão</th>
                <th>Status</th>
                <th>Criado em</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {skills.length === 0 ? (
                <tr><td colSpan={6} className="muted">Nenhum procedimento gravado ainda.</td></tr>
              ) : (
                skills.map((sk) => (
                  <tr key={sk.id}>
                    <td style={{ textTransform: 'uppercase', fontWeight: 600 }}>{sk.platform}</td>
                    <td>{sk.operation}</td>
                    <td>v{sk.version || 1}</td>
                    <td><StatusBadge status={sk.status} /></td>
                    <td className="muted">{formatDateTime(sk.created_at)}</td>
                    <td>
                      <div className="row">
                        <button className="btn btn-sm" disabled={busy} onClick={async () => { await api.reviewSkill(sk.id); await onRefresh(); }}>
                          <CheckCircle size={13} /> Aprovar
                        </button>
                        <button className="btn btn-sm" disabled={busy} onClick={async () => { await api.testSkill(sk.id); setMsg('Dry-run concluído.'); }}>
                          Testar
                        </button>
                        <button className="btn btn-sm" disabled={busy} onClick={async () => { await api.rollbackSkill(sk.id); await onRefresh(); }}>
                          <RotateCcw size={13} /> Rollback
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 className="card-title row"><Cpu size={16} /> Registro de Modelos (ModelRegistry) e Avaliação (EvalEngine)</h3>
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await api.aiEval();
                setEvalResult(res || { status: 'indisponivel', detail: 'Endpoint /api/ai/eval indisponível.' });
              } finally {
                setBusy(false);
              }
            }}
          >
            Executar benchmark (EvalEngine)
          </button>
        </div>
        {aiModels ? (
          <div className="stack" style={{ fontSize: 13 }}>
            <div>
              <strong>Perfil de hardware:</strong> {aiModels.hardwareProfile || '—'} •{' '}
              <strong>Modelo ativo:</strong> {aiModels.activeModelId || 'Determinístico'}
            </div>
            {Array.isArray(aiModels.models) && aiModels.models.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Modelo</th>
                      <th>Runtime</th>
                      <th>Visão</th>
                      <th>RAM mín.</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aiModels.models.map((m) => {
                      const isCompat = Boolean(m.compatible ?? m.eligible);
                      return (
                        <tr key={m.id}>
                          <td><strong>{m.id}</strong></td>
                          <td>{m.runtime}</td>
                          <td>{m.supportsVision ? 'Sim' : 'Não'}</td>
                          <td>{m.minFreeMemoryMb ? `${m.minFreeMemoryMb} MB` : '—'}</td>
                          <td><StatusBadge status={isCompat ? 'pronto' : 'parcial'} label={isCompat ? 'Compatível' : 'Restrito'} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 12 }}>
            Catálogo de modelos disponível quando o backend expõe <code>/api/ai/models</code>.
          </div>
        )}
        {evalResult && (
          <pre style={{ margin: 0, background: '#0f172a', color: '#e2e8f0', padding: 12, borderRadius: 8, overflowX: 'auto', fontSize: 12 }}>
            {JSON.stringify(evalResult, null, 2)}
          </pre>
        )}
      </div>

      {capabilities?.runtime && <div className="card stack">
        <div className="row" style={{justifyContent:'space-between'}}>
          <h3 className="card-title">Motor híbrido — execução e aprendizado</h3>
          <button className="btn btn-sm" onClick={async()=>setCapabilities(await api.capabilities())}>Atualizar</button>
        </div>
        <div className="muted" style={{fontSize:12}}>Navegadores ativos: {capabilities.runtime.activeBrowsers} • RAM livre: {capabilities.runtime.hardware?.freeMemoryMb ?? '—'} MB • Último navegador: {capabilities.runtime.lastChannel || '—'}</div>
        {capabilities.runtime.recovery?.length>0 ? <div className="table-wrap"><table>
          <thead><tr><th>Estratégia / operação</th><th>Tentativas</th><th>Acertos</th><th>Falhas</th><th>Tempo médio</th><th>Estado</th></tr></thead>
          <tbody>{capabilities.runtime.recovery.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.attempts}</td><td>{r.successes}</td><td>{r.failures}</td><td>{Math.round(r.meanMs)} ms</td><td>{r.retryAt>Date.now()?'Pausa temporária':'Disponível'}</td></tr>)}</tbody>
        </table></div>:<div className="muted">Nenhuma recuperação medida ainda. O histórico será preservado após o uso real.</div>}
      </div>}

      {(() => {
        const capRows = Array.isArray(capabilities?.items || capabilities)
          ? capabilities?.items || capabilities
          : Array.isArray(capabilities?.persisted) && capabilities.persisted.length > 0
          ? capabilities.persisted
          : capabilities?.platforms && typeof capabilities.platforms === 'object'
          ? Object.entries(capabilities.platforms).flatMap(([platformName, ops]) =>
              Object.entries(ops || {}).filter(([actionName])=>!['id','name','homepage'].includes(actionName)).map(([actionName, info]) => ({
                platform: platformName,
                action: actionName,
                available: Boolean(info?.available ?? info?.enabled ?? info === true),
                technicallyVerified: Boolean(info?.technicallyVerified ?? info?.verified),
                permitted: Boolean(info?.permitted ?? info?.allowed),
                blockedReason: info?.blockedReason || info?.reason || '',
              }))
            )
          : [];

        if (!capRows.length) return null;
        return (
          <div className="card stack">
            <h3 className="card-title">Capacidades por Plataforma e Operação</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Plataforma</th>
                    <th>Operação</th>
                    <th>Disponível</th>
                    <th>Verificada</th>
                    <th>Permitida</th>
                    <th>Motivo / Bloqueio</th>
                  </tr>
                </thead>
                <tbody>
                  {capRows.map((cap, idx) => (
                    <tr key={`${cap.platform}-${cap.action}-${idx}`}>
                      <td style={{ textTransform: 'uppercase', fontWeight: 600 }}>{cap.platform}</td>
                      <td>{cap.action}</td>
                      <td><StatusBadge status={cap.available ? 'pronto' : 'indisponivel'} /></td>
                      <td><StatusBadge status={cap.technicallyVerified ? 'pronto' : 'parcial'} /></td>
                      <td><StatusBadge status={cap.permitted ? 'pronto' : 'homologacao_real'} /></td>
                      <td className="muted" style={{ fontSize: 12 }}>{cap.blockedReason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 className="card-title">Diagnóstico Técnico e Reparos</h3>
          <button className="btn" disabled={busy} onClick={handleRunDiag}>
            <Wrench size={14} /> Executar diagnóstico completo
          </button>
        </div>
        {diag && (
          <pre style={{ margin: 0, background: '#0f172a', color: '#e2e8f0', padding: 14, borderRadius: 8, overflowX: 'auto', fontSize: 12 }}>
            {JSON.stringify(diag, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}
