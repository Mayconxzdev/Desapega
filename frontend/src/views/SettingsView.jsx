import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, Save } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { AiProvisionProgress, aiProvisionMessage } from '../components/AiProvisionProgress.jsx';
import { FreeCloudConnect } from '../components/FreeCloudConnect.jsx';
import {GroqSpeechConnect} from '../components/GroqSpeechConnect.jsx';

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
  const [provisionStatus,setProvisionStatus]=useState(null);
  const preparing=provisionBusy||Boolean(provisionStatus?.active||provisionStatus?.runtime?.installing);

  const [sales,setSales]=useState(null);
  const [salesBusy,setSalesBusy]=useState(false);
  const [accountBusy, setAccountBusy] = useState('');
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
    api.aiProvisionStatus().then(res=>{setProvisionStatus(res);setProvisionResult(res.last);}).catch(()=>{});
    api.listBackups().then((res) => setBackups(Array.isArray(res) ? res : res?.backups || [])).catch(() => {});

    const tauriInvoke = window.__TAURI__?.core?.invoke;
    if (tauriInvoke) {
      setIsTauri(true);
      tauriInvoke('get_autostart').then(setAutostart).catch(() => {});
    }
  }, []);

  useEffect(()=>{
    if(!preparing)return;
    let disposed=false,timer;
    const refresh=async()=>{
      try{
        const status=await api.aiProvisionStatus();
        if(disposed)return;
        setProvisionStatus(status);
        if(!provisionBusy&&status.last)setProvisionResult(status.last);
      }catch{}
      if(!disposed)timer=setTimeout(refresh,2000);
    };
    void refresh();
    return ()=>{disposed=true;clearTimeout(timer);};
  },[preparing,provisionBusy]);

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
    if (preparing) return;
    setProvisionBusy(true);setProvisionResult(null);setProvisionStatus(null);setErr('');setMsg('');
    try{
      const result=await api.aiProvision({allowDownload:provisionConsent,allowRuntimeInstall:provisionConsent,requireVision:provisionVision});
      setProvisionResult(result);
      if(result.state==='ready'){
        setMsg('Modelo verificado e aprovado no benchmark.');
      }else if(result?.reason){
        setErr(aiProvisionMessage(result.reason));
      }
      await Promise.allSettled([api.aiStatus().then(setAiInfo),api.aiModels().then(setAiModels)]);
    }catch(error){setErr(error.message);}
    finally{setProvisionStatus(null);setProvisionBusy(false);}
  }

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
      setMsg('Backup restaurado. Fila e publicações pausadas: verifique as contas, revise as operações pendentes e confirme a retomada.');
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
      {err && <div className="alert alert-danger" role="alert">{err}</div>}
      {msg && <div className="alert alert-success" role="status">{msg}</div>}

      {sales&&<form className="card stack" onSubmit={async e=>{e.preventDefault();setSalesBusy(true);setErr('');setMsg('');try{setSales(await api.saveSalesConfig({autoReplyEnabled:sales.autoReplyEnabled,primaryChannel:sales.primaryChannel,inboxIntervalMinutes:sales.inboxIntervalMinutes}));setMsg('Preferências de atendimento salvas.');}catch(error){setErr(error.message);}finally{setSalesBusy(false);}}}>
        <h3 className="card-title">Atendimento pelo celular</h3>
        <div className="field">
          <label htmlFor="sales-primary-channel">Canal de notificações</label>
          <select id="sales-primary-channel" className="input" value={sales.primaryChannel} onChange={e=>setSales({...sales,primaryChannel:e.target.value})}><option value="auto">Automático (WhatsApp preferencial)</option><option value="whatsapp">WhatsApp</option><option value="telegram">Telegram</option></select>
        </div>
        <div className="field"><label htmlFor="sales-inbox-interval">Verificar novas mensagens</label><select id="sales-inbox-interval" className="input" value={sales.inboxIntervalMinutes??20} onChange={e=>setSales({...sales,inboxIntervalMinutes:Number(e.target.value)})}>{[5,10,15,20,30,60].map(n=><option key={n} value={n}>A cada {n} minutos{n===20?" (recomendado)":""}</option>)}</select><small className="muted">Sem consultas de navegador fora do intervalo. Sem anuncios ativos, as consultas param.</small></div>
        <label className="row"><input type="checkbox" checked={sales.autoReplyEnabled} onChange={e=>setSales({...sales,autoReplyEnabled:e.target.checked})}/> Responder automaticamente perguntas simples com dados confirmados</label>
        <p className="muted">Descontos e fechamento exigem sua decisão. O atendimento real depende de sessão e operação homologadas; ativar esta opção não libera plataformas bloqueadas.</p>
        {!sales.livePublishingEnabled&&<div className="alert alert-info">Modo comercial real ainda desativado (rascunho local).</div>}
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button className="btn btn-primary" disabled={salesBusy}>Salvar preferências</button>
          {!sales.livePublishingEnabled ? (
            <button
              type="button"
              className="btn"
              disabled={salesBusy}
              onClick={async () => {
                setSalesBusy(true);
                setErr('');
                setMsg('');
                try {
                  const res = await api.setLiveMode({ enabled: true, confirmOwnerAuthorization: true });
                  setSales((prev) => ({ ...prev, livePublishingEnabled: Boolean(res?.livePublishingEnabled) }));
                  setMsg(`Modo comercial real ativado para: ${(res?.authorizedPlatforms || []).map((p) => p.toUpperCase()).join(', ')}.`);
                  await onRefresh();
                } catch (error) {
                  setErr(error.message);
                } finally {
                  setSalesBusy(false);
                }
              }}
            >
              Ativar postagem e atendimento real
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={salesBusy}
              onClick={async () => {
                setSalesBusy(true);
                setErr('');
                setMsg('');
                try {
                  await api.setLiveMode({ enabled: false });
                  setSales((prev) => ({ ...prev, livePublishingEnabled: false }));
                  setMsg('Modo seguro (rascunho local) reativado.');
                  await onRefresh();
                } catch (error) {
                  setErr(error.message);
                } finally {
                  setSalesBusy(false);
                }
              }}
            >
              Voltar para modo rascunho
            </button>
          )}
        </div>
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
                  <button
                    className="btn btn-sm"
                    disabled={accountBusy === plat}
                    onClick={async () => {
                      setAccountBusy(plat);
                      setErr('');
                      setMsg('');
                      try {
                        await api.connectAccount(plat);
                        await onRefresh();
                        setMsg(`Janela de conexão aberta para ${plat.toUpperCase()}.`);
                      } catch (error) {
                        setErr(error.message);
                      } finally {
                        setAccountBusy('');
                      }
                    }}
                  >
                    Conectar
                  </button>
                  {acc && (
                    <button
                      className="btn btn-sm"
                      disabled={accountBusy === plat}
                      onClick={async () => {
                        setAccountBusy(plat);
                        setErr('');
                        setMsg('');
                        try {
                          await api.disconnectAccount(plat);
                          await onRefresh();
                          setMsg(`Conta ${plat.toUpperCase()} desconectada.`);
                        } catch (error) {
                          setErr(error.message);
                        } finally {
                          setAccountBusy('');
                        }
                      }}
                    >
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
            <label htmlFor="ai-mode-select">Modo de operação</label>
            {aiMode === null ? <span role="status">Carregando configuração...</span> : <select id="ai-mode-select" className="select" value={aiMode} onChange={(e) => setAiMode(e.target.value)}>
              <option value="free-cloud">Nuvem gratuita (sem modelos locais)</option>
              <option value="auto">Automático (detecta runtimes locais e fallback)</option>
              <option value="ollama">Ollama local (localhost:11434)</option>
              <option value="lmstudio">LM Studio local (localhost:1234)</option>
              <option value="llamacpp">llama.cpp local (servidor existente)</option>
              <option value="cloud">Nuvem legada (pode gerar cobranças)</option>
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
            <div className="field">
              <label htmlFor="llamacpp-url">Endpoint local do llama.cpp</label>
              <input id="llamacpp-url" className="input" value={llamaCppUrl} onChange={e=>setLlamaCppUrl(e.target.value)}/>
            </div>
            <div className="field">
              <label htmlFor="llamacpp-model">Identificador do modelo no servidor</label>
              <input id="llamacpp-model" className="input" value={llamaCppModel} onChange={e=>setLlamaCppModel(e.target.value)} placeholder="ID retornado por /v1/models"/>
            </div>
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
                <label htmlFor="cloud-provider-select">Provedor</label>
                <select id="cloud-provider-select" className="select" value={cloudProvider} onChange={(e) => setCloudProvider(e.target.value)}>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="cloud-api-key">Chave de API (armazenada com DPAPI)</label>
                <input id="cloud-api-key" className="input" type="password" placeholder="sk-..." value={cloudKey} onChange={(e) => setCloudKey(e.target.value)} />
              </div>
            </>
          )}
          <button className="btn btn-primary" type="submit"><Save size={14} /> Salvar IA</button>
          <FreeCloudConnect onChange={s=>{setAiInfo(s);setAiMode(s.preferredMode||'auto');setCloudOptIn(s.cloudOptIn===true);}} />
              <GroqSpeechConnect />
          <div className="stack">
            <strong>Preparar IA local automaticamente</strong>
            <p className="muted" style={{fontSize:12,margin:0}}>Detecta o Ollama, seleciona um modelo leve compatível, verifica sua identidade e testa antes de ativar. O modo atual continua disponível.</p>
            <label className="row" style={{fontSize:12}}>
              <input type="checkbox" checked={provisionConsent} onChange={e=>setProvisionConsent(e.target.checked)} disabled={preparing}/>
              Autorizar instalação portátil do Ollama (se ausente), consulta ao registro e download de um modelo. Pode usar vários GB; requer espaço livre.
            </label>
            <label className="row" style={{fontSize:12}}>
              <input type="checkbox" checked={provisionVision} onChange={e=>setProvisionVision(e.target.checked)} disabled={preparing}/>
              Preparar modelo com visão e exigir benchmark visual (necessário para homologar os observadores externos).
            </label>
            <button type="button" className="btn btn-sm" disabled={preparing} onClick={prepareLocalModel}>{preparing?'Verificando e preparando…':'Preparar modelo local'}</button>
            {preparing && <AiProvisionProgress status={provisionStatus}/>}
            {provisionResult && <div role="status" className="muted" style={{fontSize:12}}>{provisionResult.state==='ready'?'Modelo preparado: '+provisionResult.tag:aiProvisionMessage(provisionResult.reason)}{provisionResult.runtime?.download&&<div>Arquivo parcial: {Math.floor(provisionResult.runtime.download.bytes/1048576)} de {Math.ceil(provisionResult.runtime.download.total/1048576)} MiB. Ainda não verificado.</div>}</div>}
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
            Backups incluem produtos, anúncios, habilidades e histórico, com verificação SHA-256. Não transferem credenciais ou autorizações de execução. A restauração exige nova verificação das contas.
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
