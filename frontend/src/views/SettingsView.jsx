import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, Save } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function SettingsView({ data, onRefresh }) {
  const [aiMode, setAiMode] = useState(null);
  const [cloudProvider, setCloudProvider] = useState('openai');
  const [cloudKey, setCloudKey] = useState('');
  const [cloudOptIn, setCloudOptIn] = useState(false);
  const [llamaCppEnabled,setLlamaCppEnabled]=useState(false);
  const [llamaCppUrl,setLlamaCppUrl]=useState('http://127.0.0.1:8080/v1');
  const [llamaCppModel,setLlamaCppModel]=useState('');
  const [aiInfo, setAiInfo] = useState(null);
  const [aiModels, setAiModels] = useState(null);
  const [provisionConsent,setProvisionConsent]=useState(false);
  const [provisionVision,setProvisionVision]=useState(false);
  const [provisionBusy,setProvisionBusy]=useState(false);
  const [provisionResult,setProvisionResult]=useState(null);

  const [sales,setSales]=useState(null);
  const [salesBusy,setSalesBusy]=useState(false);
  const [backups, setBackups] = useState([]);
  const [autostart, setAutostart] = useState(false);
  const [isTauri, setIsTauri] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api.salesConfig().then(setSales).catch(()=>{});
    api.aiStatus().then((res) => {
      setAiInfo(res);
      const modeVal = res?.preferredMode ?? res?.mode;
      setAiMode(modeVal || 'auto');
      if (typeof res?.cloudOptIn === 'boolean') setCloudOptIn(res.cloudOptIn);
      setLlamaCppEnabled(res?.llamaCppEnabled===true);
      if(res?.llamaCppUrl)setLlamaCppUrl(res.llamaCppUrl);
      setLlamaCppModel(res?.llamaCppModel||'');
    }).catch((error) => setErr(error.message || 'Não foi possível carregar as configurações de IA.'));
    api.aiModels().then((res) => { if (res) setAiModels(res); }).catch(() => {});
    api.aiProvisionStatus().then(res=>setProvisionResult(res.last)).catch(()=>{});
    api.listBackups().then((res) => setBackups(Array.isArray(res) ? res : res?.backups || [])).catch(() => {});

    const tauriInvoke = window.__TAURI__?.core?.invoke;
    if (tauriInvoke) {
      setIsTauri(true);
      tauriInvoke('get_autostart').then(setAutostart).catch(() => {});
    }
  }, []);

  async function handleSaveAi(e) {
    e.preventDefault();
    if (!aiMode) return;
    setErr('');
    setMsg('');
    try {
      await api.aiConfig({
        mode: aiMode,
        provider: cloudProvider,
        apiKey: cloudKey || undefined,
        cloudOptIn,
        llamaCppEnabled:llamaCppEnabled||aiMode==='llamacpp',
        models:{llamaCppUrl,llamaCppModel},
      });
      setCloudKey('');
      const st = await api.aiStatus();
      setAiInfo(st);
      setMsg('Configuração de IA salva com criptografia local.');
    } catch (error) {
      setErr(error.message);
    }
  }

  async function prepareLocalModel() {
    if (provisionBusy) return;
    setProvisionBusy(true);setErr('');setMsg('');
    try{
      const result=await api.aiProvision({allowDownload:provisionConsent,allowRuntimeInstall:provisionConsent,requireVision:provisionVision});
      setProvisionResult(result);
      if(result.state==='ready'){setMsg('Modelo verificado e aprovado no benchmark.');setAiInfo(await api.aiStatus());setAiModels(await api.aiModels());}
    }catch(error){setErr(error.message);}
    finally{setProvisionBusy(false);}
  }
  const provisioningMessages={
    no_compatible_pinned_model:'Autorize a consulta ao registro e o download para preparar um modelo compatível.',
    runtime_missing:'Ollama local indisponível. O modo determinístico continua disponível.',
    runtime_consent_required:'Autorize a instalação do runtime portátil.',
    runtime_install_failed:'Não foi possível baixar, verificar ou extrair o runtime.',
    runtime_integrity_failed:'O runtime anterior não passou na verificação de integridade; não foi sobrescrito.',
    runtime_start_failed:'O runtime instalado não respondeu.',
    restart_limit:'Limite de recuperação atingido. O modo determinístico permanece disponível.',
    port_occupied:'A porta do Ollama está ocupada por outro processo, que não foi alterado.',
    external_runtime_unowned:'A porta padrão responde a um serviço que o Desapega não iniciou. Ele não será usado nem alterado; a IA permanece no modo determinístico.',
    runtime_not_owned:'Não foi possível confirmar que o processo na porta pertence ao Desapega. A operação de IA foi bloqueada.',
    runtime_listener_unowned:'O processo iniciado pelo Desapega não é o dono da porta local. Nenhum modelo será enviado para esse serviço.',
    runtime_listener_unverified:'Não foi possível confirmar o proprietário da porta local. A IA local foi bloqueada.',
    unsupported_platform:'Instalação automática disponível apenas em Windows x64; runtimes locais existentes podem ser usados.',
    insufficient_memory:'Este perfil exige pelo menos 8 GB de RAM total; o modo determinístico permanece disponível.',
    official_manifest_unavailable:'Registro oficial indisponível. Nenhum modelo não verificado foi ativado.',
    official_manifest_invalid:'Manifesto inválido; nenhum modelo foi ativado.',
    digest_mismatch:'Identidade do modelo não confere. Não foi ativado.',
    digest_changed:'O modelo mudou durante a avaliação. Não foi ativado.',
    insufficient_disk:'Espaço insuficiente para o download.',
    benchmark_failed:'O modelo não passou na avaliação. O modo anterior foi preservado.',
    active_negotiation:'Há atendimento em andamento. Tente novamente após sua conclusão.',
    download_failed:'O download do modelo falhou. O modelo anterior foi preservado.',
    runtime_inventory_failed:'Não foi possível verificar o inventário após o download.',
    benchmark_execution_failed:'A avaliação do modelo não pôde ser executada.',
    runtime_or_benchmark_error:'Falha na preparação. O modo anterior foi preservado.',
    download_consent_required:'Autorize o download para continuar.'
  };

  async function handleCreateBackup() {
    setErr('');
    try {
      await api.createBackup();
      const res = await api.listBackups();
      setBackups(Array.isArray(res) ? res : res?.backups || []);
      setMsg('Backup criado com verificação SHA-256.');
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleRestoreBackup(filePath) {
    setErr('');
    try {
      await api.restoreBackup(filePath);
      setMsg('Backup restaurado com sucesso.');
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleToggleAutostart(enabled) {
    const tauriInvoke = window.__TAURI__?.core?.invoke;
    if (!tauriInvoke) return;
    try {
      await tauriInvoke('set_autostart', { enabled });
      setAutostart(enabled);
      setMsg(enabled ? 'Inicialização com o Windows ativada.' : 'Inicialização com o Windows desativada.');
    } catch (error) {
      setErr(String(error));
    }
  }

  const accounts = data?.accounts || [];

  return (
    <div className="stack">
      {err && <div className="alert alert-danger">{err}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      {sales&&<form className="card stack" onSubmit={async e=>{e.preventDefault();setSalesBusy(true);setErr('');try{setSales(await api.saveSalesConfig({autoReplyEnabled:sales.autoReplyEnabled,primaryChannel:sales.primaryChannel}));setMsg('Preferências de atendimento salvas.');}catch(error){setErr(error.message);}finally{setSalesBusy(false);}}}>
        <h3 className="card-title">Atendimento pelo celular</h3>
        <label>Canal de notificações<select className="input" value={sales.primaryChannel} onChange={e=>setSales({...sales,primaryChannel:e.target.value})}><option value="auto">Automático (WhatsApp preferencial)</option><option value="whatsapp">WhatsApp</option><option value="telegram">Telegram</option></select></label>
        <label className="row"><input type="checkbox" checked={sales.autoReplyEnabled} onChange={e=>setSales({...sales,autoReplyEnabled:e.target.checked})}/> Responder automaticamente perguntas simples com dados confirmados</label>
        <p className="muted">Descontos e fechamento exigem sua decisão. O atendimento real depende de sessão e operação homologadas; ativar esta opção não libera plataformas bloqueadas.</p>
        {!sales.livePublishingEnabled&&<div className="alert alert-info">Modo comercial real ainda desativado.</div>}
        <button className="btn btn-primary" disabled={salesBusy}>Salvar preferências</button>
      </form>}
      <div className="grid-2">
        <div className="card stack">
          <h3 className="card-title">Contas Conectadas</h3>
          {['olx', 'facebook'].map((plat) => {
            const acc = accounts.find((a) => a.platform === plat);
            return (
              <div key={plat} className="row" style={{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <div>
                  <strong style={{ textTransform: 'uppercase' }}>{plat}</strong>
                  <div className="muted" style={{ fontSize: 12 }}>{acc?.accountLabel || acc?.account_label || 'Não conectada'}</div>
                </div>
                <div className="row">
                  <StatusBadge status={acc?.status || 'disconnected'} />
                  <button className="btn btn-sm" onClick={async () => { await api.connectAccount(plat); await onRefresh(); }}>
                    Conectar
                  </button>
                  {acc && (
                    <button className="btn btn-sm" onClick={async () => { await api.disconnectAccount(plat); await onRefresh(); }}>
                      Desconectar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <form className="card stack" onSubmit={handleSaveAi}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 className="card-title">Inteligência Artificial</h3>
            <StatusBadge
              status={(aiInfo?.activeProvider ?? aiInfo?.activeMode) ? 'pronto' : 'draft'}
              label={aiInfo?.activeProvider ?? aiInfo?.activeMode ?? 'Determinístico'}
            />
          </div>
          <div className="field">
            <label>Modo de operação</label>
            {aiMode === null ? <span role="status">Carregando configuração...</span> : <select className="select" value={aiMode} onChange={(e) => setAiMode(e.target.value)}>
              <option value="auto">Automático (detecta runtimes locais e fallback)</option>
              <option value="ollama">Ollama local (localhost:11434)</option>
              <option value="lmstudio">LM Studio local (localhost:1234)</option>
              <option value="llamacpp">llama.cpp local (servidor existente)</option>
              <option value="cloud">Nuvem (OpenAI / Gemini / Anthropic)</option>
              <option value="deterministic">Sem IA (Modo determinístico offline)</option>
            </select>}
          </div>
          <label className="row" style={{ fontSize: 13 }}>
            <input
              type="checkbox"
              checked={cloudOptIn}
              onChange={(e) => setCloudOptIn(e.target.checked)}
            />
            Permitir uso opcional de IA na nuvem (opt-in explícito)
          </label>
          <label className="row" style={{fontSize:13}}>
            <input type="checkbox" checked={llamaCppEnabled||aiMode==='llamacpp'} disabled={aiMode==='llamacpp'} onChange={e=>setLlamaCppEnabled(e.target.checked)}/>
            Permitir llama.cpp local como alternativa
          </label>
          {(llamaCppEnabled||aiMode==='llamacpp')&&<>
            <label>Endpoint local do llama.cpp</label>
            <input className="input" value={llamaCppUrl} onChange={e=>setLlamaCppUrl(e.target.value)}/>
            <label>Identificador do modelo no servidor</label>
            <input className="input" value={llamaCppModel} onChange={e=>setLlamaCppModel(e.target.value)} placeholder="ID retornado por /v1/models"/>
            <small className="muted">O servidor deve estar instalado e iniciado. Este modo não baixa executáveis nem pesos automaticamente.</small>
          </>}
          {aiModels?.hardwareProfile && (
            <div className="muted" style={{ fontSize: 12 }}>
              Perfil de hardware detectado: <strong>{aiModels.hardwareProfile}</strong>
              {aiModels.activeModelId ? ` • Modelo ativo: ${aiModels.activeModelId}` : ''}
            </div>
          )}
          {aiMode === 'cloud' && (
            <>
              <div className="field">
                <label>Provedor</label>
                <select className="select" value={cloudProvider} onChange={(e) => setCloudProvider(e.target.value)}>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                </select>
              </div>
              <div className="field">
                <label>Chave de API (armazenada com DPAPI)</label>
                <input className="input" type="password" placeholder="sk-..." value={cloudKey} onChange={(e) => setCloudKey(e.target.value)} />
              </div>
            </>
          )}
          <button className="btn btn-primary" type="submit"><Save size={14} /> Salvar IA</button>
          <div className="stack">
            <strong>Preparar IA local automaticamente</strong>
            <p className="muted" style={{fontSize:12,margin:0}}>Detecta o Ollama, seleciona um modelo leve compatível, verifica sua identidade e testa antes de ativar. O modo atual continua disponível.</p>
            <label className="row" style={{fontSize:12}}>
              <input type="checkbox" checked={provisionConsent} onChange={e=>setProvisionConsent(e.target.checked)} disabled={provisionBusy}/>
              Autorizar instalação portátil do Ollama (se ausente), consulta ao registro e download de um modelo. Pode usar vários GB; requer espaço livre.
            </label>
            <label className="row" style={{fontSize:12}}>
              <input type="checkbox" checked={provisionVision} onChange={e=>setProvisionVision(e.target.checked)} disabled={provisionBusy}/>
              Preparar modelo com visão e exigir benchmark visual (necessário para homologar os observadores externos).
            </label>
            <button type="button" className="btn btn-sm" disabled={provisionBusy} onClick={prepareLocalModel}>{provisionBusy?'Verificando e preparando…':'Preparar modelo local'}</button>
            {provisionResult && <div role="status" className="muted" style={{fontSize:12}}>{provisionResult.state==='ready'?'Modelo preparado: '+provisionResult.tag:(provisioningMessages[provisionResult.reason]||'Preparação não concluída.')}</div>}
          </div>
        </form>
      </div>

      <div className="grid-2">
        <div className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 className="card-title">Backups e Restauração</h3>
            <button className="btn btn-sm btn-primary" onClick={handleCreateBackup}>
              <Download size={14} /> Criar backup agora
            </button>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            Backups incluem produtos, anúncios, habilidades e histórico, com verificação SHA-256 (sem expor cookies).
          </p>
          {backups.length === 0 ? (
            <div className="muted">Nenhum backup criado ainda.</div>
          ) : (
            backups.map((b) => {
              const bPath = b.filePath ?? b.file_path;
              const bCreated = b.createdAt ?? b.created_at;
              return (
                <div key={b.id || bPath} className="row" style={{ justifyContent: 'space-between', fontSize: 12, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <strong>{String(bPath || '').split(/[\\/]/).pop()}</strong>
                    <div className="muted">{formatDateTime(bCreated)}</div>
                  </div>
                  <button className="btn btn-sm" onClick={() => handleRestoreBackup(bPath)}>
                    <RotateCcw size={13} /> Restaurar
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="card stack">
          <h3 className="card-title">Aplicativo Desktop Windows</h3>
          <label className="row">
            <input
              type="checkbox"
              checked={autostart}
              disabled={!isTauri}
              onChange={(e) => handleToggleAutostart(e.target.checked)}
            />
            Iniciar Desapega automaticamente ao ligar o Windows
          </label>
          {!isTauri && (
            <div className="muted" style={{ fontSize: 12 }}>
              Disponível quando executado pelo aplicativo instalado (Tauri Desktop).
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
