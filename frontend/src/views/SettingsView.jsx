import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Download, RotateCcw, Wrench } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { FreeCloudConnect } from '../components/FreeCloudConnect.jsx';
import { MARKETPLACES, accountPresentation, channelConnections, verifiedSession } from '../sales-state.js';

const Diagnostics = lazy(() => import('./AdvancedToolsView.jsx').then(module => ({ default: module.AdvancedToolsView })));
const INTERVALS = [5, 10, 15, 20, 30, 60];

function Backups({ onRefresh }) {
  const [backups, setBackups] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function load() {
    const result = await api.listBackups();
    return Array.isArray(result) ? result : result?.backups || [];
  }

  useEffect(() => {
    let active = true;
    load().then(result => { if (active) setBackups(result); })
      .catch(() => { if (active) setError('Não foi possível carregar os backups.'); });
    return () => { active = false; };
  }, []);

  async function create() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.createBackup();
      setBackups(await load());
      setMessage('Backup criado.');
    } catch (err) {
      setError(err.message || 'O backup não foi criado.');
    } finally {
      setBusy(false);
    }
  }

  async function restore(filePath) {
    if (!window.confirm('Restaurar o backup agora? O atendimento e a publicação serão pausados.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.restoreBackup(filePath);
      setMessage('Backup restaurado. Verifique as contas antes de retomar a operação.');
      await onRefresh();
    } catch (err) {
      setError(err.message || 'Não foi possível restaurar o backup.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack">
    <p className="muted">O backup guarda seus dados e anúncios. Depois de restaurar, verifique as contas novamente.</p>
    {error && <div className="alert alert-danger" role="alert">{error}</div>}
    {message && <div className="alert alert-success" role="status">{message}</div>}
    <div><button type="button" className="btn btn-sm" onClick={create} disabled={busy}>
      <Download size={14} aria-hidden="true" /> Criar backup agora
    </button></div>
    {backups === null ? (!error && <p role="status">Carregando backups…</p>) : backups.length === 0
      ? <p className="muted">Nenhum backup criado ainda.</p>
      : <ul className="detail-list">{backups.map(backup => {
        const filePath = backup.filePath ?? backup.file_path;
        return <li key={backup.id || filePath} className="detail-row">
          <div>
            <strong>{String(filePath).split(/[\\/]/).pop()}</strong>
            <div className="muted">{formatDateTime(backup.createdAt ?? backup.created_at)}</div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => restore(filePath)} disabled={busy}>
            <RotateCcw size={14} aria-hidden="true" /> Restaurar
          </button>
        </li>;
      })}</ul>}
  </div>;
}

function WindowsStartup() {
  const [enabled, setEnabled] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invoke = window.__TAURI__?.core?.invoke;

  useEffect(() => {
    if (!invoke) return;
    let mounted = true;
    invoke('get_autostart').then(state => { if (mounted) setEnabled(state === true); })
      .catch(() => { if (mounted) setError('Não foi possível consultar a inicialização do Windows.'); });
    return () => { mounted = false; };
  }, [invoke]);

  async function save(next) {
    setBusy(true);
    setError('');
    try {
      await invoke('set_autostart', { enabled: next });
      setEnabled(next);
    } catch {
      setError('Não foi possível atualizar a inicialização do Windows.');
    } finally {
      setBusy(false);
    }
  }
  if (!invoke) return null;
  return <div className="stack">
    <label className="row">
      <input type="checkbox" checked={enabled === true} disabled={busy || enabled === null}
        onChange={event => save(event.target.checked)} />
      Abrir o Desapega ao iniciar o Windows
    </label>
    {error && <p className="muted" role="alert">{error}</p>}
  </div>;
}

function SupportReport() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  async function create() {
    setBusy(true);
    setError('');
    setReport(null);
    try {
      setReport(await api.createSupportReport());
    } catch (err) {
      setError(err.message || 'Não foi possível preparar o relatório.');
    } finally {
      setBusy(false);
    }
  }
  return <div className="stack">
    <p className="muted">Executa verificações locais e prepara um ZIP sem sessões, cookies, chaves, conversas, telefones ou dados de anúncios.</p>
    <div>
      <button type="button" className="btn btn-sm" onClick={create} disabled={busy}>
        <Wrench size={14} aria-hidden="true" /> {busy ? 'Verificando e preparando…' : 'Diagnosticar e preparar relatório'}
      </button>
    </div>
    {error && <div className="alert alert-danger" role="alert">{error}</div>}
    {report && <div className="alert alert-success stack" role="status">
      <span>ZIP pronto · {report.sizeBytes} bytes · SHA-256 {report.sha256}</span>
      <a className="btn btn-sm" href={report.downloadUrl} download={report.fileName}>Baixar relatório de suporte</a>
    </div>}
  </div>;
}

function BrowserCompanionStatus() {
  const [state,setState] = useState(null);
  const [loading,setLoading] = useState(false);
  const [browser,setBrowser] = useState('Brave');
  const [extensionId,setExtensionId] = useState('');
  const [registrationMessage,setRegistrationMessage] = useState('');
  const [registrationError,setRegistrationError] = useState('');
  const [probe,setProbe] = useState(null);
  async function probeTabs(){
    setLoading(true);setProbe(null);
    try{setProbe(await api.probeExtension());setState(await api.getExtensionStatus());}
    catch{setProbe({error:true});}
    finally{setLoading(false);}
  }
  async function check() {
    setLoading(true);
    try { setState(await api.getExtensionStatus()); }
    finally { setLoading(false); }
  }
  useEffect(()=>{void check();},[]);
  const clients=Array.isArray(state?.activeClients)?state.activeClients:[];
  const tabs=clients.flatMap(client=>Array.isArray(client.marketplaceTabs)?client.marketplaceTabs:[]);
  async function registerHost(){
    if(!/^[a-p]{32}$/.test(extensionId.trim())){
      setRegistrationError('Copie o ID de 32 letras mostrado na extensão carregada.');
      return;
    }
    if(!window.confirm('Registrar o host Desapega somente no navegador ' + browser + ' e permitir a comunicação com esta extensão?'))return;
    setLoading(true);setRegistrationError('');setRegistrationMessage('');
    try{
      const result=await api.registerNativeMessagingHost({browser,extensionId:extensionId.trim(),confirm:true});
      setRegistrationMessage('Host registrado para ' + browser + '. Abra a extensão em uma aba autorizada e verifique a conexão.');
      setExtensionId('');
      setState(await api.getExtensionStatus());
    }catch(error){setRegistrationError(error.message || 'Não foi possível registrar o host nativo.');}
    finally{setLoading(false);}
  }
  return <details className="card disclosure">
    <summary>Usar meu navegador habitual (Brave, Chrome ou Edge)</summary>
    <div className="stack disclosure-body">
      <p className="muted">Você pode manter sua conta aberta no navegador que já utiliza. A extensão Desapega Companion conecta o navegador ao aplicativo, sem copiar senhas, cookies nem todo o seu perfil. <strong>Não precisa registrar novamente o ID se a conexão está ativa.</strong> Para continuar observando abas, o navegador precisa permanecer aberto. A extensão não inicia o navegador quando o Windows está fechado ou suspenso.</p>
      <p role="status">{state?.connected
        ? 'Extensão comunicando com o Desapega. Isso ainda não comprova que a conta está autenticada ou que publicar e responder estejam liberados.'
        : 'Extensão não detectada. A conta do navegador não é automaticamente conectada ao Desapega.'}</p>
      {state?.nativeHostFilesPrepared===false&&<p className="muted" role="status">
        Falta preparar o host de comunicação deste navegador. Os arquivos da extensão podem estar presentes, mas o instalador ainda precisa registrar um ID de extensão real, com sua autorização.
      </p>}
      {Array.isArray(state?.nativeMessagingRegistrations)&&<ul className="detail-list">{state.nativeMessagingRegistrations.map(item=><li key={item.browser} className="detail-row">
        <span>{item.browser}: {item.status==='inspection_failed'?'não foi possível verificar':item.status==='registered_valid'?'host registrado':item.status==='registered_stale'?'registro antigo sem manifesto válido':item.status==='not_registered'?'não registrado':'indisponível neste Windows'}</span>
      </li>)}</ul>}
      {tabs.length>0&&<p className="muted">Abas compatíveis observadas: {tabs.length}. O acesso à área dos seus anúncios ainda precisa ser verificado.</p>}
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={check} disabled={loading}>
          {loading?'Verificando…':'Verificar conexão da extensão'}
        </button>
        <button type="button" className="btn btn-sm" onClick={probeTabs} disabled={loading||!state?.connected}>Testar acesso às abas (somente leitura)</button>
      </div>
      {probe?.error&&<p className="muted" role="status">O teste de comunicação falhou; consulte o relatório de suporte.</p>}
      {probe?.checks?.map(item=><p key={item.platform} className="muted" role="status">
        {item.platform==='olx'?'OLX':'Facebook'}: {item.state==='page_observable'?'Extensão respondeu, '+item.fieldCount+' campos observados (NÃO comprova login nem anúncio)':item.state==='external_restriction'?'Site impôs restrição':'Extensão não conseguiu ler a aba autorizada'}.
      </p>)}
      <div className="stack">
        <p className="muted">Para autorizar o navegador: abra a página de extensões, ative o modo desenvolvedor, carregue a pasta Desapega Companion abaixo e copie o ID mostrado pelo navegador. Cole o ID aqui para o Desapega registrar o host. Depois abra a OLX ou o Marketplace e verifique a conexão. A autorização afeta só o navegador escolhido.</p>
        {state?.extensionDir&&<code style={{overflowWrap:'anywhere'}}>{state.extensionDir}</code>}
        <label className="field">Navegador
          <select className="input" value={browser} onChange={event=>setBrowser(event.target.value)}>
            {['Brave','Chrome','Edge'].map(item=><option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">ID real da extensão
          <input className="input" value={extensionId} onChange={event=>setExtensionId(event.target.value.trim())} placeholder="32 letras de a a p" autoComplete="off" />
        </label>
        <button type="button" className="btn btn-sm" disabled={loading||!state?.extensionFilesPresent||!state?.extensionDir||!/^[a-p]{32}$/.test(extensionId.trim())} onClick={registerHost}>
          Registrar host autorizado
        </button>
        {registrationMessage&&<p className="muted" role="status">{registrationMessage}</p>}
        {registrationError&&<p className="alert alert-danger" role="alert">{registrationError}</p>}
        <small className="muted">O instalador inclui os arquivos, mas o navegador exige permissão explícita. Se OLX ou Facebook bloquearem uma operação, o Desapega não tentará contornar a restrição.</small>
      </div>
    </div>
  </details>;
}

export function SettingsView({ data, onRefresh, onOpenWizard }) {
  const [sales, setSales] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [support, setSupport] = useState(false);
  const [backups, setBackups] = useState(false);
  const [diagnostics, setDiagnostics] = useState(false);
  const channels = channelConnections(data);

  useEffect(() => {
    let active = true;
    api.salesConfig().then(value => { if (active) setSales(value); })
      .catch(() => { if (active) setError('Não foi possível carregar as preferências de atendimento.'); });
    return () => { active = false; };
  }, []);

  async function perform(kind, task) {
    if (busy) return;
    setBusy(kind);
    setError('');
    setMessage('');
    try {
      await task();
    } catch (err) {
      setError(err.message || 'Não foi possível atualizar a configuração.');
    } finally {
      setBusy('');
    }
  }

  function saveSales(event) {
    event.preventDefault();
    return perform('sales', async () => {
      setSales(await api.saveSalesConfig({
        autoReplyEnabled: sales.autoReplyEnabled,
        primaryChannel: sales.primaryChannel,
        inboxIntervalMinutes: sales.inboxIntervalMinutes,
      }));
      setMessage('Preferências de atendimento salvas.');
      await onRefresh();
    });
  }

  function disconnect(market) {
    if (!window.confirm('Desconectar a conta da ' + market.name + '?')) return;
    return perform(market.id, async () => {
      await api.disconnectAccount(market.id);
      setMessage('Conta desconectada.');
      await onRefresh();
    });
  }

  return (
    <div className="stack settings-view">
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {message && <div className="alert alert-success" role="status">{message}</div>}
      <section className="card stack" aria-labelledby="settings-connections">
        <h2 id="settings-connections" className="card-title">Conexões</h2>
        <ul className="detail-list">
          {MARKETPLACES.map(market => {
            const account = (data.accounts || []).find(item => item.platform === market.id);
            const connected = verifiedSession(account);
            return <li className="detail-row" key={market.id}>
              <strong>{market.name}</strong>
              <div className="row detail-actions">
                <StatusBadge {...accountPresentation(account)} />
                <button type="button" className="btn btn-sm" disabled={Boolean(busy)}
                  onClick={() => connected ? disconnect(market) : onOpenWizard(market.setupStep)}>
                  {connected ? 'Desconectar' : account?.hasSession ? 'Revisar conexão' : 'Conectar'}
                  <span className="sr-only"> {market.name}</span>
                </button>
              </div>
            </li>;
          })}
          <li className="detail-row">
            <div>
              <strong>Canal no celular</strong>
              <div className="muted">
                {channels.whatsapp && channels.telegram ? 'WhatsApp e Telegram conectados'
                  : channels.whatsapp ? 'WhatsApp conectado' : channels.telegram ? 'Telegram conectado' : 'Sem canal conectado'}
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => onOpenWizard('E')}>
              {channels.whatsapp || channels.telegram ? 'Gerenciar canal' : 'Conectar canal'}
            </button>
          </li>
        </ul>
      </section>

      <BrowserCompanionStatus />

      <section className="card stack" aria-labelledby="settings-attendance">
        <h2 id="settings-attendance" className="card-title">Atendimento</h2>
        {sales && <form className="stack" onSubmit={saveSales}>
          <div className="grid-2">
            <label className="field">
              Canal de avisos
              <select className="input" value={sales.primaryChannel} onChange={e => setSales({ ...sales, primaryChannel: e.target.value })}>
                <option value="auto">Canal conectado (WhatsApp se ambos)</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="telegram">Telegram</option>
              </select>
            </label>
            <label className="field">
              Verificar novas mensagens
              <select className="input" value={sales.inboxIntervalMinutes ?? 20}
                onChange={e => setSales({ ...sales, inboxIntervalMinutes: Number(e.target.value) })}>
                {INTERVALS.map(interval => <option key={interval} value={interval}>A cada {interval} minutos</option>)}
              </select>
            </label>
          </div>
          <label className="row">
            <input type="checkbox" checked={sales.autoReplyEnabled} onChange={e => setSales({ ...sales, autoReplyEnabled: e.target.checked })} />
            Responder automaticamente com os dados confirmados
          </label>
          <div><button className="btn" type="submit" disabled={Boolean(busy)}>
            {busy === 'sales' ? 'Salvando…' : 'Salvar preferências'}
          </button></div>
        </form>}
        <div className="detail-row">
          <p className="muted">{data.livePublishingEnabled ? 'Operação externa autorizada. O estado depende de cada plataforma.' : 'Publicação e atendimento na plataforma aguardam ativação.'}</p>
          {data.livePublishingEnabled
            ? <button type="button" className="btn btn-sm" disabled={Boolean(busy)} onClick={() => perform('live', async () => {
              await api.setLiveMode({ enabled: false });
              setMessage('Publicação e atendimento externos desativados.');
              await onRefresh();
            })}>Desativar operação externa</button>
            : <button type="button" className="btn btn-sm" onClick={() => onOpenWizard('G')}>Revisar ativação</button>}
        </div>
      </section>

      <details className="card disclosure">
        <summary>IA na nuvem (opcional)</summary>
        <div className="disclosure-body"><FreeCloudConnect /></div>
      </details>

      <details className="card disclosure" onToggle={event => setSupport(event.currentTarget.open)}>
        <summary>Suporte e manutenção</summary>
        {support && <div className="stack disclosure-body">
          <div><button type="button" className="btn btn-sm" onClick={() => onOpenWizard('A')}>Abrir assistente</button></div>
          <div className="card stack">
            <h3 className="card-title">Diagnóstico e suporte</h3>
            <SupportReport />
          </div>
          <WindowsStartup />
          <details className="disclosure" onToggle={event => setBackups(event.currentTarget.open)}>
            <summary>Backups e restauração</summary>
            {backups && <div className="disclosure-body"><Backups onRefresh={onRefresh} /></div>}
          </details>
          <details className="disclosure" onToggle={event => setDiagnostics(event.currentTarget.open)}>
            <summary>Diagnóstico e ferramentas avançadas</summary>
            {diagnostics && <div className="disclosure-body">
              <Suspense fallback={<p role="status">Carregando ferramentas…</p>}><Diagnostics data={data} onRefresh={onRefresh} /></Suspense>
            </div>}
          </details>
        </div>}
      </details>
    </div>
  );
}
