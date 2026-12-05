import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const PORTAL = 'https://openrouter.ai/keys';
const PROVIDERS = [
  { id:'openrouter', label:'OpenRouter', signup:PORTAL, regex:'^sk-or-v1-[A-Za-z0-9_-]{16,200}$', availability:'requires_free_tier' },
  { id:'cloudflare', label:'Cloudflare Workers AI', signup:'https://dash.cloudflare.com/profile/api-tokens',
    regex:'^[A-Za-z0-9_-]{32,128}$', requiresAccountId:true, availability:'requires_free_tier' },
  { id:'groq', label:'GroqCloud', signup:'https://console.groq.com/keys',
    regex:'^gsk_[A-Za-z0-9_-]{16,200}$', availability:'free_plan_unverified' },
];
const messages = {
  eligible:'Plano gratuito verificado para esta conexão. Teste a resposta antes de usar.',
  quota_exhausted:'A cota gratuita acabou. As regras locais continuam disponíveis.',
  invalid_key:'Chave não reconhecida. Confira o valor copiado.',
  invalid_account:'Informe o ID da sua conta Cloudflare (32 caracteres hexadecimais).',
  free_plan_unverified:'Ainda não é possível comprovar o plano gratuito desta conta. Nenhuma chamada de inferência será feita.',
  ineligible_account:'A conta não foi verificada como exclusivamente gratuita. Nenhuma inferência foi enviada.',
  quota_unknown:'Não foi possível verificar a cota gratuita. A IA permanece indisponível.',
  unavailable:'Não foi possível verificar o provedor. Confira a conexão.',
  inference_ok:'Resposta de teste recebida com custo informado igual a zero. O atendimento comercial exige homologação à parte.',
  not_verified:'Resposta de teste não validada. As regras locais continuam disponíveis.',
  consent_required:'Autorize o uso da nuvem antes de conectar.',
  disconnected:'Conexão removida deste computador.',
  awaiting:'Autorize a conexão no seu navegador habitual.',
  exchanging:'Validando a autorização.',
  expired:'Autorização expirou. Inicie novamente.',
  denied:'Autorização não concedida.',
  cancelled:'Autorização cancelada.',
};

export function FreeCloudConnect({onChange}) {
  const [key,setKey]=useState('');
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState(null);
  const [notice,setNotice]=useState('');
  const [provider,setProvider]=useState('openrouter');
  const [accountId,setAccountId]=useState('');
  const [oauthState,setOAuthState]=useState('idle');
  const [authUrl,setAuthUrl]=useState('');
  const authorizing=['starting','awaiting','exchanging'].includes(oauthState);
  const cloudInfo=s=>s.freeCloud?{...s.freeCloud,providerHealth:s.commercialGateway?.health}:null;
  const options=status?.providers?.length ? status.providers : PROVIDERS;
  const selected=options.find(item=>item.id===provider)??options[0];
  const canConnect=selected && selected.availability!=='free_plan_unverified';
  const accountReady=!selected?.requiresAccountId || /^[a-f0-9]{32}$/i.test(accountId.trim());
  const isOpenRouter=selected?.id==='openrouter';
  const active=status?.configured && status.provider===provider;

  useEffect(()=>{
    let alive=true;
    api.aiStatus().then(s=>{
      if(!alive)return;
      const next=cloudInfo(s);
      setStatus(next);
      if(next?.provider)setProvider(next.provider);
    }).catch(()=>{});
    api.freeCloudOAuthStatus().then(s=>{if(alive)setOAuthState(s.state)}).catch(()=>{});
    return()=>{alive=false};
  },[]);
  useEffect(()=>{
    if(!authorizing)return;
    let alive=true,timer;
    const check=async()=>{
      try {
        const s=await api.freeCloudOAuthStatus();
        if(!alive)return;
        setOAuthState(s.state);
        if(!['starting','awaiting','exchanging'].includes(s.state)){
          setAuthUrl('');
          setNotice(messages[s.state]||'Autorização finalizada.');
          await refresh();
          return;
        }
      }catch{}
      if(alive)timer=setTimeout(check,1200);
    };
    timer=setTimeout(check,1200);
    return()=>{alive=false;clearTimeout(timer)};
  },[authorizing]);

  async function refresh(){
    const s=await api.aiStatus();
    setStatus(cloudInfo(s));
    onChange?.(s);
  }
  async function run(action){
    if(busy)return;
    setBusy(true);setNotice('');
    try {
      const result=await action();
      setNotice(messages[result.state]||'Configuração atualizada.');
      await refresh();
    }catch{
      setNotice('Não foi possível concluir. Confira a conexão e tente novamente.');
    }finally{setKey('');setBusy(false)}
  }
  function pasteKey(event){
    if(busy||authorizing||!consent||!canConnect||!accountReady)return;
    const pasted=event.clipboardData.getData('text/plain').trim();
    if(!new RegExp(selected.regex).test(pasted))return;
    event.preventDefault();
    void run(()=>api.connectFreeCloud(pasted,true,{provider:selected.id,...(selected.requiresAccountId?{accountId:accountId.trim()}: {})}));
  }
  async function startOAuth(){
    if(busy||authorizing||!consent||!isOpenRouter)return;
    setBusy(true);setNotice('');
    try {
      const s=await api.startFreeCloudOAuth(consent);
      setOAuthState(s.state);
      setNotice(messages[s.state]||'Verificando autorização.');
      if(s.authorizationUrl){
        setAuthUrl(s.authorizationUrl);
        const invoke=window.__TAURI__?.core?.invoke;
        if(invoke)await invoke('open_free_cloud_auth',{url:s.authorizationUrl});
        else window.open(s.authorizationUrl,'_blank','noopener,noreferrer');
      }
    }catch{setNotice('Não foi possível abrir a autorização. Use a conexão manual.')}
    finally{setBusy(false)}
  }
  async function cancelOAuth(){
    try {
      const s=await api.cancelFreeCloudOAuth();
      setOAuthState(s.state);setAuthUrl('');
      setNotice(messages[s.state]||'Autorização cancelada.');
    }catch{setNotice('Não foi possível cancelar agora.')}
  }
  async function openPortal(){
    try {
      if(!isOpenRouter){window.open(selected.signup,'_blank','noopener,noreferrer');return}
      const invoke=window.__TAURI__?.core?.invoke;
      if(invoke)await invoke('open_free_cloud_portal');
      else window.open(selected.signup,'_blank','noopener,noreferrer');
    }catch{setNotice('Abra o endereço do provedor no navegador habitual.')}
  }
  return <section className="card stack" aria-label="Inteligência gratuita na nuvem">
    <strong>Inteligência gratuita na nuvem</strong>
    <p className="muted">Opcional: o Desapega funciona com regras locais sem chave. A IA ajuda somente nas perguntas que exigem interpretação.</p>
    <label className="field">Provedor gratuito
      <select className="input" value={provider} disabled={busy||authorizing}
        onChange={e=>{setProvider(e.target.value);setKey('');setNotice('')}}>
        {options.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}
      </select>
    </label>
    <p className="muted">{canConnect
      ? 'Antes de ativar, o Desapega valida a chave, o plano e a cota disponível. Nunca converte automaticamente para plano pago.'
      : 'Este provedor tem modalidade gratuita, mas a API ainda não comprova que sua conta está no plano gratuito. A conexão fica desabilitada para evitar cobrança.'}</p>
    <button className="btn" type="button" onClick={openPortal}>Abrir página do {selected?.label??'provedor'}</button>
    <label className="field">Chave de conexão
      <input className="input" type="password" value={key} autoComplete="off" spellCheck={false}
        onChange={e=>setKey(e.target.value)} onPaste={pasteKey}
        placeholder="Cole aqui a chave" disabled={busy||!canConnect}/>
    </label>
    {selected?.requiresAccountId&&<label className="field">ID da conta Cloudflare
      <input className="input" value={accountId} maxLength={32} autoComplete="off" spellCheck={false}
        placeholder="32 caracteres da conta" onChange={e=>setAccountId(e.target.value)}
        disabled={busy}/>
    </label>}
    <label className="row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>
      Autorizo enviar apenas trechos mínimos de atendimento ao provedor escolhido, conforme suas condições de privacidade.
    </label>
    <div className="row">
      {isOpenRouter&&<button type="button" className="btn btn-primary"
        disabled={busy||authorizing||!consent} onClick={startOAuth}>Entrar e conectar automaticamente</button>}
      {authorizing&&<button type="button" className="btn" onClick={cancelOAuth}>Cancelar autorização</button>}
      <button type="button" className="btn btn-primary"
        disabled={busy||authorizing||!consent||!key.trim()||!canConnect||!accountReady}
        onClick={()=>run(()=>api.connectFreeCloud(key.trim(),consent,{provider:selected.id,
          ...(selected.requiresAccountId?{accountId:accountId.trim()}: {})}))}>Conectar gratuitamente</button>
      <button type="button" className="btn" disabled={busy||authorizing||!active}
        onClick={()=>run(()=>api.testFreeCloud())}>Testar resposta</button>
      <button type="button" className="btn" disabled={busy||authorizing||!status?.configured}
        onClick={()=>run(async()=>{await api.disconnectFreeCloud();return {state:'disconnected'}})}>Desconectar todas as IAs</button>
    </div>
    {authUrl&&<div className="muted" style={{overflowWrap:'anywhere'}}>
      Link de autorização para a tentativa atual: {authUrl}
    </div>}
    {status&&<div className="muted" role="status">
      {status.configured?'Principal: '+status.provider:'Sem conexão'}
      {status.connectedProviders?.length>1?' · '+status.connectedProviders.length+' provedores gratuitos conectados com recuperação automática':''}
      {' · '+(status.dailyRequests??0)+'/'+(status.dailyLimit??45)+' chamadas locais hoje'}
      {Number.isInteger(status.health?.remaining)?' · '+status.health.remaining+' restantes informadas pelo provedor':''}
    </div>}
    {status?.providerHealth?.disabled&&<div role="status">Conexão pausada após {status.providerHealth.failures} falhas. Nova tentativa disponível às {new Date(status.providerHealth.retryAt).toLocaleTimeString('pt-BR')}.</div>}
    {notice&&<div role="status">{notice}</div>}
    <small className="muted">Você pode conectar mais de um provedor gratuito; o último conectado é principal e os anteriores ficam como alternativas. Desconectar apaga todas as conexões. Cotas e modelos podem mudar. Sem confirmação do custo zero, o Desapega usa regras locais. Não há cobrança automática.</small>
  </section>;
}
