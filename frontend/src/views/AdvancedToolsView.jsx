import React, { useEffect, useState } from 'react';
import { Play, Square, CheckCircle, RotateCcw, Wrench, Cpu, Activity, RefreshCw } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { LabIntegrationsPanel } from '../components/LabIntegrationsPanel.jsx';

const MEMORY_DOMAIN_LABELS = {
  semantic: 'Semântica',
  procedural: 'Procedural (Skills)',
  episodic: 'Episódica',
  visual: 'Visual',
  recovery: 'Recuperação',
  performance: 'Desempenho',
  commercial: 'Comercial',
  configuration: 'Configuração',
};

const TASK_CLASS_LABELS = {
  known_form: 'Formulário conhecido',
  changed_form: 'Formulário alterado',
  visual_ambiguity: 'Ambiguidade visual',
};

function formatHardwareLabel(hw) {
  if (!hw) return 'Não informado';
  if (typeof hw === 'string') return hw;
  if (hw.label) return hw.label;
  const parts = [];
  if (hw.tier) parts.push(`Perfil ${hw.tier}`);
  else if (typeof hw.lowMemoryProfile === 'boolean') {
    parts.push(hw.lowMemoryProfile ? 'Perfil econômico (≤8 GB)' : 'Perfil padrão');
  }
  if (hw.ramGb != null) parts.push(`${Math.round(Number(hw.ramGb) * 10) / 10} GB RAM`);
  else if (hw.totalRamGb != null) parts.push(`${hw.totalRamGb} GB RAM`);
  else if (hw.totalMemoryMb != null) parts.push(`${Math.round((hw.totalMemoryMb / 1024) * 10) / 10} GB RAM`);
  if (hw.maxConcurrentBrowsers != null) parts.push(`máx. ${hw.maxConcurrentBrowsers} navegador(es)`);
  if (hw.freeRamGb != null) parts.push(`${hw.freeRamGb} GB livre`);
  else if (hw.freeMemoryMb != null) parts.push(`${hw.freeMemoryMb} MB livre`);
  return parts.join(' • ') || 'Detectado';
}

export function AdvancedToolsView({ data, onRefresh }) {
  const [platform, setPlatform] = useState('lab');
  const [operation, setOperation] = useState('publish');
  const [diag, setDiag] = useState(null);
  const [aiModels, setAiModels] = useState(null);
  const [evalResult, setEvalResult] = useState(null);
  const [capabilities, setCapabilities] = useState(null);
  const [coopStatus, setCoopStatus] = useState(null);
  const [skillTestResult, setSkillTestResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function refreshCooperativeStatus() {
    const res = await api.getCooperativeStatus();
    if (res) setCoopStatus(res);
  }

  useEffect(() => {
    api.aiModels().then((res) => { if (res) setAiModels(res); }).catch(() => {});
    api.capabilities().then((res) => { if (res) setCapabilities(res); }).catch(() => {});
    refreshCooperativeStatus().catch(() => {});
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

  async function handleReviewSkill(skillId) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await api.reviewSkill(skillId);
      setMsg('Procedimento aprovado para uso.');
      await onRefresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTestSkill(skillId) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await api.testSkill(skillId);
      setSkillTestResult({ skillId, ...(res || {}) });
      if (res?.ok === false) {
        setErr(`Teste do procedimento falhou: ${(res.errors || []).join('; ') || 'verifique os seletores'}`);
      } else {
        setMsg(res?.realBrowserTested ? 'Teste validado no navegador.' : 'Dry-run estrutural concluído.');
      }
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRollbackSkill(skillId) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await api.rollbackSkill(skillId);
      setMsg('Versão do procedimento revertida.');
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

  async function handleRegisterExtensionManifests() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await api.registerExtensionManifests();
      setMsg(
        res?.chromiumManifestPath
          ? `Manifestos Native Messaging gerados em ${res.chromiumManifestPath}`
          : 'Manifestos Native Messaging preparados.',
      );
      await refreshCooperativeStatus();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCooperativeRollback(skPlatform, skOperation) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await api.rollbackCooperativeSkill({
        platform: skPlatform,
        operation: skOperation,
        reason: 'ui_manual_rollback',
      });
      setMsg(
        res?.ok
          ? `Rollback executado para ${skPlatform.toUpperCase()} / ${skOperation}.`
          : `Nenhuma revisão anterior disponível para rollback em ${skPlatform.toUpperCase()} / ${skOperation}.`,
      );
      await refreshCooperativeStatus();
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
            <select
              className="select"
              aria-label="Plataforma para gravação"
              style={{ width: 140 }}
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
            >
              <option value="lab">Lab Local</option>
              <option value="olx">OLX</option>
              <option value="facebook">Facebook</option>
            </select>
            <select
              className="select"
              aria-label="Operação para gravação"
              style={{ width: 160 }}
              value={operation}
              onChange={(e) => setOperation(e.target.value)}
            >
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
        <div className="table-scroll table-wrap">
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
                    <td className="muted">{formatDateTime(sk.createdAt ?? sk.created_at)}</td>
                    <td>
                      <div className="row">
                        <button className="btn btn-sm" disabled={busy} onClick={() => handleReviewSkill(sk.id)}>
                          <CheckCircle size={13} /> Aprovar
                        </button>
                        <button className="btn btn-sm" disabled={busy} onClick={() => handleTestSkill(sk.id)}>
                          Testar
                        </button>
                        <button className="btn btn-sm" disabled={busy} onClick={() => handleRollbackSkill(sk.id)}>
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
        {skillTestResult && (
          <div className={`alert ${skillTestResult.ok === false ? 'alert-danger' : 'alert-info'}`} style={{ fontSize: 12 }}>
            <strong>Resultado do teste ({skillTestResult.skillId}):</strong>{' '}
            {skillTestResult.ok === false ? 'Falhou' : 'OK'} • Modo: {skillTestResult.mode || 'dry-run'} • Passos:{' '}
            {skillTestResult.stepCount ?? 0} • Navegador real: {skillTestResult.realBrowserTested ? 'Sim' : 'Não'}
            {Array.isArray(skillTestResult.errors) && skillTestResult.errors.length > 0 && (
              <div>Erros: {skillTestResult.errors.join(' | ')}</div>
            )}
          </div>
        )}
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
              <div className="table-scroll table-wrap">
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
        {capabilities.runtime.recovery?.length>0 ? <div className="table-scroll table-wrap"><table>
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
            <div className="table-scroll table-wrap">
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
          <h3 className="card-title row"><Activity size={16} /> Núcleo Cooperativo &amp; Aprendizado (Tempo Real)</h3>
          <button
            className="btn btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await refreshCooperativeStatus();
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={13} /> Atualizar
          </button>
        </div>

        {coopStatus ? (
          <div className="stack" style={{ fontSize: 13 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong>Hardware detectado:</strong> {formatHardwareLabel(coopStatus.hardwareProfile)}
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                Outbox pendente: {coopStatus.outboxCount ?? 0} • Eventos recentes:{' '}
                {Array.isArray(coopStatus.recentEvents) ? coopStatus.recentEvents.length : 0}
              </div>
            </div>

            {coopStatus.agentTeam && (
              <section className="stack" aria-label="Equipe cooperativa">
                <strong>Equipe cooperativa de 7 agentes</strong>
                <div className="muted" style={{fontSize:12}}>Coordenação nativa integrada ao núcleo. OpenClaw permanece em laboratório; atividade local não comprova publicação comercial.</div>
                <div className="grid-3">
                  {coopStatus.agentTeam.roles.map(role => (
                    <div className="card" key={role.role} style={{padding:12}}>
                      <strong style={{textTransform:'capitalize'}}>{role.role}</strong>
                      <div className="muted" style={{fontSize:12}}>{role.running} em execução · {role.queued} na fila</div>
                      <div style={{fontSize:12,marginTop:6}}>{role.actions.reduce((n,a)=>n+a.returned,0)} retornos · {role.actions.reduce((n,a)=>n+a.failed+a.interrupted,0)} falhas/interrupções</div>
                    </div>
                  ))}
                </div>
                {coopStatus.agentTeam.lastAudit && <div className="muted" style={{fontSize:12}}>Auditoria local: {coopStatus.agentTeam.lastAudit.jobsAwaitingVerification} tarefas aguardando verificação · {coopStatus.agentTeam.lastAudit.jobsNeedingAttention} exigem atenção · {coopStatus.agentTeam.lastAudit.listingsMissingExternalIdentity} anúncios sem identidade externa.</div>}
              </section>
            )}
            {coopStatus.rankedByTask && typeof coopStatus.rankedByTask === 'object' ? (
              <div className="stack" style={{ gap: 8 }}>
                <strong>Ranking do Capability Router por classe de tarefa</strong>
                <div className="grid-3">
                  {Object.entries(TASK_CLASS_LABELS).map(([taskKey, taskLabel]) => {
                    const items = Array.isArray(coopStatus.rankedByTask[taskKey])
                      ? coopStatus.rankedByTask[taskKey]
                      : [];
                    return (
                      <div key={taskKey} className="card" style={{ padding: 12 }}>
                        <div style={{ fontWeight: 700, marginBottom: 6 }}>{taskLabel}</div>
                        {items.length === 0 ? (
                          <div className="muted" style={{ fontSize: 12 }}>Nenhum especialista elegível.</div>
                        ) : (
                          <div className="stack" style={{ gap: 6 }}>
                            {items.slice(0, 4).map((item) => (
                              <div key={item.id} className="row" style={{ justifyContent: 'space-between', fontSize: 12 }}>
                                <span>
                                  <strong>{item.id}</strong>{' '}
                                  <span className="muted">({item.qualificationScope || '—'})</span>
                                </span>
                                <span className="muted">
                                  {typeof item.score === 'number' ? item.score.toFixed(2) : '—'} • {item.health || '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: 12 }}>
                Ranking por classe de tarefa indisponível no momento.
              </div>
            )}

            <div className="stack" style={{ gap: 8 }}>
              <strong>Memória Operacional (8 domínios segregados)</strong>
              <div className="grid-4">
                {Object.entries(MEMORY_DOMAIN_LABELS).map(([domainKey, domainLabel]) => (
                  <div key={domainKey} className="card" style={{ padding: 10 }}>
                    <div className="kpi-label">{domainLabel}</div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>
                      {coopStatus.operationalMemory?.domains?.[domainKey] ?? 0}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <strong>Central de Eventos, Extensão Companion &amp; Redundância Independente</strong>
                <span className="muted" style={{ fontSize: 12 }}>
                  Fontes: {coopStatus.eventHub?.authorizedSources?.length ?? 0} • Eventos:{' '}
                  {coopStatus.eventHub?.totalEvents ?? 0} • Grupos independentes:{' '}
                  {coopStatus.transportIndependence?.independentGroupCount ?? 0}
                </span>
              </div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span className="badge">
                  Extensão MV3 (Chrome/Edge/Firefox):{' '}
                  {coopStatus.extensionBridge?.connected
                    ? `Conectada (${coopStatus.extensionBridge.activeClients?.length ?? 0})`
                    : coopStatus.extensionBridge?.extensionFilesPresent
                      ? 'Pronta para pareamento local'
                      : 'Indisponível'}
                </span>
                {(coopStatus.transportIndependence?.groups ?? []).map((grp) => (
                  <span key={grp.dependencyGroup} className="badge">
                    {grp.dependencyGroup}: {grp.groupHealthy ? 'saudável' : 'isolado'}
                  </span>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={handleRegisterExtensionManifests}
                >
                  Gerar manifestos Native Messaging
                </button>
              </div>
            </div>

            <div className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong>Skills / Procedimentos IR Aprendidos</strong>
                {coopStatus.learning && (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Total: {coopStatus.learning.totalSkills ?? 0} • Qualificadas:{' '}
                    {coopStatus.learning.qualifiedCount ?? 0} • Candidatas:{' '}
                    {coopStatus.learning.candidateCount ?? 0} • Quarentena:{' '}
                    {coopStatus.learning.quarantinedCount ?? 0} • Reuso determinístico:{' '}
                    {typeof coopStatus.learning.deterministicReuseRate === 'number'
                      ? `${Math.round(coopStatus.learning.deterministicReuseRate * 100)}%`
                      : '—'}
                  </span>
                )}
              </div>
              {Array.isArray(coopStatus.learning?.skills) && coopStatus.learning.skills.length > 0 ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Plataforma</th>
                        <th>Operação</th>
                        <th>Revisão</th>
                        <th>Status</th>
                        <th>Origem / Assinatura</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coopStatus.learning.skills.map((sk, idx) => {
                        const level = sk.status ?? sk.level ?? 'candidate';
                        const rev = sk.activeRevision ?? sk.latestRevision ?? sk.revision ?? 1;
                        const canRollback =
                          ['olx', 'facebook', 'lab'].includes(sk.platform) &&
                          sk.canRollback !== false &&
                          (Number(sk.revisionCount) > 1 || Number(rev) > 1 || sk.rollbackRevision != null);
                        return (
                          <tr key={`${sk.skillId || sk.platform}-${sk.operation}-${rev || idx}`}>
                            <td style={{ textTransform: 'uppercase', fontWeight: 600 }}>{sk.platform}</td>
                            <td>{sk.operation}</td>
                            <td>r{rev} ({sk.revisionCount ?? 1})</td>
                            <td><StatusBadge status={level} /></td>
                            <td className="muted" style={{ fontSize: 12 }}>
                              {sk.provenance || sk.formSignature || '—'}
                            </td>
                            <td>
                              {canRollback ? (
                                <button
                                  className="btn btn-sm"
                                  disabled={busy}
                                  onClick={() => handleCooperativeRollback(sk.platform, sk.operation)}
                                >
                                  <RotateCcw size={13} /> Rollback
                                </button>
                              ) : (
                                <span className="muted" style={{ fontSize: 12 }}>—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="muted" style={{ fontSize: 12 }}>
                  Nenhuma Skill IR registrada na memória procedural ainda.
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 12 }}>
            Estado do núcleo cooperativo indisponível no momento.
          </div>
        )}
      </div>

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
