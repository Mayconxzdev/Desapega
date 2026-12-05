import React,{useEffect,useState} from 'react';
import { api } from '../api.js';

const PORTAL='https://openrouter.ai/keys';
const messages={
  eligible:'Conta gratuita reconhecida. Teste a inteligência antes de começar.',
  quota_exhausted:'Conta gratuita conectada, mas a cota acabou. As regras locais continuam disponíveis.',
  invalid_key:'Chave não reconhecida. Confira se copiou a chave inteira.',
  ineligible_account:'Conta não reconhecida como exclusivamente gratuita. Nenhuma chamada de IA foi realizada.',
  quota_unknown:'Não foi possível verificar a cota gratuita. A inteligência permanece indisponível.',
  unavailable:'Não foi possível verificar o provedor. Confira a conexão.',
  inference_ok:'Resposta de teste recebida com custo informado igual a zero. A homologação comercial é separada.',
  not_verified:'Resposta de teste não validada. As regras locais continuam disponíveis.',
  consent_required:'Ative primeiro a modalidade gratuita e autorize o uso da nuvem.',
  disconnected:'Conexão removida deste computador.',
  awaiting:'Entre no OpenRouter pelo navegador e autorize a conexão.',
  exchanging:'Validando a autorização.',
  expired:'Autorização expirou. Inicie novamente.',
  denied:'Autorização não concedida.',
  cancelled:'Autorização cancelada.',
};
export function FreeCloudConnect({onChange}){
 const [key,setKey]=useState('');
 const [consent,setConsent]=useState(false);
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState(null);
 const [notice,setNotice]=useState('');
 const [oauthState,setOAuthState]=useState('idle');
 const [authUrl,setAuthUrl]=useState('');
 const authorizing=['starting','awaiting','exchanging'].includes(oauthState);
 const cloudInfo=s=>s.freeCloud?{...s.freeCloud,providerHealth:s.commercialGateway?.health}:null;
 useEffect(()=>{let alive=true;api.aiStatus().then(s=>{if(alive)setStatus(cloudInfo(s))}).catch(()=>{});return()=>{alive=false}},[]);
 useEffect(()=>{let alive=true;api.freeCloudOAuthStatus().then(s=>{if(alive)setOAuthState(s.state)}).catch(()=>{});return()=>{alive=false}},[]);
 useEffect(()=>{if(!authorizing)return;let alive=true,timer;const check=async()=>{try{const s=await api.freeCloudOAuthStatus();if(!alive)return;setOAuthState(s.state);if(!['starting','awaiting','exchanging'].includes(s.state)){setAuthUrl('');setNotice(messages[s.state]||'Autorização concluída.');await refresh();return;}}catch{}if(alive)timer=setTimeout(check,1200)};timer=setTimeout(check,1200);return()=>{alive=false;clearTimeout(timer)};},[authorizing]);
 async function refresh(){const s=await api.aiStatus();setStatus(cloudInfo(s));onChange?.(s);}
 async function run(action){
   if(busy)return;
   setBusy(true);setNotice('');
   try{
     const result=await action();
     setNotice(messages[result.state]||'Configuração atualizada.');
     await refresh();
   }catch{setNotice('Não foi possível concluir. Confira a conexão e tente novamente.');}
   finally{setKey('');setBusy(false);}
 }
 function pasteKey(event){
   if(busy||authorizing||!consent||!status?.connectCatalog)return;
   const pasted=event.clipboardData.getData('text/plain').trim();
   if(!new RegExp(status.connectCatalog.regex).test(pasted))return;
   event.preventDefault();
   void run(()=>api.connectFreeCloud(pasted,true));
 }
 async function startOAuth(){
   if(busy||authorizing||!consent)return;
   setBusy(true);setNotice('');
   try{
     const s=await api.startFreeCloudOAuth(consent);
     setOAuthState(s.state);setNotice(messages[s.state]||'Verificando autorização.');
     if(s.authorizationUrl){
       setAuthUrl(s.authorizationUrl);
       const invoke=window.__TAURI__?.core?.invoke;
       if(invoke)await invoke('open_free_cloud_auth',{url:s.authorizationUrl});
       else window.open(s.authorizationUrl,'_blank','noopener,noreferrer');
     }
   }catch{setNotice('Não foi possível abrir a autorização. Use o link abaixo ou a conexão manual.');}
   finally{setBusy(false);}
 }
 async function cancelOAuth(){
   try{const s=await api.cancelFreeCloudOAuth();setOAuthState(s.state);setAuthUrl('');setNotice(messages[s.state]||'Autorização cancelada.');}catch{setNotice('Não foi possível cancelar agora.');}
 }
 async function openPortal(){
   const portal=status?.connectCatalog?.signup??PORTAL;
   try{
     const invoke=window.__TAURI__?.core?.invoke;
     if(invoke)await invoke('open_free_cloud_portal');
     else window.open(portal,'_blank','noopener,noreferrer');
   }catch{setNotice('Abra este endereço no navegador: '+portal);}
 }
 return <section className="card stack" aria-label="Inteligência gratuita na nuvem">
   <strong>Inteligência gratuita na nuvem</strong>
   <p className="muted">Sem instalar modelos. Esta conexão inicial ajuda a interpretar dúvidas dos compradores; as respostas mantêm as regras comerciais do Desapega.</p>
   <ol style={{margin:'0 0 0 18px',padding:0}}>
     <li>Crie uma conta gratuita no OpenRouter. Não compre créditos.</li>
     <li>Crie uma chave exclusiva para o Desapega e copie.</li>
     <li>Cole abaixo. O programa verifica a modalidade gratuita.</li>
   </ol>
   <button className="btn" type="button" onClick={openPortal}>Abrir página de conexão</button>
   <label className="field">Chave de conexão
     <input className="input" type="password" value={key} autoComplete="off" spellCheck={false} onChange={e=>setKey(e.target.value)} onPaste={pasteKey} placeholder="Cole aqui a chave" disabled={busy}/>
   </label>
   <label className="row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/> Autorizo enviar mensagens curtas de atendimento ao provedor externo, conforme suas condições de privacidade.</label>
   <div className="row">
     <button type="button" className="btn btn-primary" disabled={busy||authorizing||!consent} onClick={startOAuth}>Entrar e conectar automaticamente</button>
     {authorizing&&<button type="button" className="btn" onClick={cancelOAuth}>Cancelar autorização</button>}
   </div>
   {authUrl&&<div className="muted" style={{overflowWrap:'anywhere'}}>Se o navegador não abriu, copie o endereço: {authUrl}</div>}
   <div className="row">
     <button type="button" className="btn btn-primary" disabled={busy||authorizing||!consent||!key.trim()} onClick={()=>run(()=>api.connectFreeCloud(key.trim(),consent))}>Conectar gratuitamente</button>
     <button type="button" className="btn" disabled={busy||authorizing||!status?.configured} onClick={()=>run(()=>api.testFreeCloud())}>Testar resposta</button>
     <button type="button" className="btn" disabled={busy||authorizing||!status?.configured} onClick={()=>run(async()=>{await api.disconnectFreeCloud();return {state:'disconnected'}})}>Desconectar</button>
   </div>
   {status&&<div className="muted" role="status">{status.configured?'Chave salva':'Sem conexão'} · {status.dailyRequests??0}/{status.dailyLimit??45} solicitações locais hoje{Number.isInteger(status.health?.remaining)?' · '+status.health.remaining+' restantes informadas pelo provedor':''}</div>}
   {status?.providerHealth?.disabled&&<div role="status">Conexão pausada após {status.providerHealth.failures} falhas seguidas. A próxima tentativa fica disponível às {new Date(status.providerHealth.retryAt).toLocaleTimeString('pt-BR')}. As regras locais continuam disponíveis.</div>}
   {notice&&<div role="status">{notice}</div>}
   <small className="muted">Cotas e modelos gratuitos podem mudar. Neste modo, o sistema não troca para um modelo pago. Se houver um modelo local já qualificado, ele pode interpretar dúvidas quando a nuvem falhar; caso contrário, são usadas as regras locais. Leia as condições de privacidade do provedor antes de conectar.</small>
 </section>;
}
