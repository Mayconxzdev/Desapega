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
};
export function FreeCloudConnect({onChange}){
 const [key,setKey]=useState('');
 const [consent,setConsent]=useState(false);
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState(null);
 const [notice,setNotice]=useState('');
 useEffect(()=>{let alive=true;api.aiStatus().then(s=>{if(alive)setStatus(s.freeCloud||null)}).catch(()=>{});return()=>{alive=false}},[]);
 async function refresh(){const s=await api.aiStatus();setStatus(s.freeCloud||null);onChange?.(s);}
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
 async function openPortal(){
   try{
     const invoke=window.__TAURI__?.core?.invoke;
     if(invoke)await invoke('open_free_cloud_portal');
     else window.open(PORTAL,'_blank','noopener,noreferrer');
   }catch{setNotice('Abra este endereço no navegador: '+PORTAL);}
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
     <input className="input" type="password" value={key} autoComplete="off" spellCheck={false} onChange={e=>setKey(e.target.value)} placeholder="Cole aqui a chave" disabled={busy}/>
   </label>
   <label className="row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/> Autorizo enviar mensagens curtas de atendimento ao provedor externo, conforme suas condições de privacidade.</label>
   <div className="row">
     <button type="button" className="btn btn-primary" disabled={busy||!consent||!key.trim()} onClick={()=>run(()=>api.connectFreeCloud(key.trim(),consent))}>Conectar gratuitamente</button>
     <button type="button" className="btn" disabled={busy||!status?.configured} onClick={()=>run(()=>api.testFreeCloud())}>Testar resposta</button>
     <button type="button" className="btn" disabled={busy||!status?.configured} onClick={()=>run(async()=>{await api.disconnectFreeCloud();return {state:'disconnected'}})}>Desconectar</button>
   </div>
   {status&&<div className="muted" role="status">{status.configured?'Chave salva':'Sem conexão'} · {status.dailyRequests??0}/{status.dailyLimit??45} solicitações locais hoje{Number.isInteger(status.health?.remaining)?' · '+status.health.remaining+' restantes informadas pelo provedor':''}</div>}
   {notice&&<div role="status">{notice}</div>}
   <small className="muted">Cotas e modelos gratuitos podem mudar. Neste modo, o sistema não troca para um modelo pago. Leia as condições de privacidade do provedor antes de conectar.</small>
 </section>;
}
