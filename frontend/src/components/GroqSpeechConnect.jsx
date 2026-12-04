import React,{useEffect,useState} from 'react';
import {api} from '../api.js';

const signup='https://console.groq.com/keys';
export function GroqSpeechConnect(){
 const [status,setStatus]=useState(null),[key,setKey]=useState('');
 const [consent,setConsent]=useState(false),[free,setFree]=useState(false);
 const [busy,setBusy]=useState(false),[note,setNote]=useState('');
 useEffect(()=>{let active=true;api.groqSpeechStatus().then(v=>{if(active)setStatus(v)}).catch(()=>{});return()=>{active=false}},[]);
 async function perform(action){
  if(busy)return;setBusy(true);setNote('');
  try{
   const result=await action();
   setNote(({connected:'Transcrição conectada para os próximos áudios.',disconnected:'Transcrição desconectada.',invalid_key:'Chave inválida.',consent_required:'Autorize o envio e confirme a modalidade gratuita.',model_not_available:'Modelo de voz indisponível nesta conta.',unavailable:'Não consegui validar. Tente mais tarde.'})[result.state]||'Configuração atualizada.');
   setStatus(await api.groqSpeechStatus());
  }catch{setNote('Não foi possível concluir a conexão.');}
  finally{setBusy(false);setKey('');}
 }
 return <details className="card stack" aria-label="Transcrição de áudios opcional">
  <summary>Áudios do vendedor (opcional, sem modelo instalado)</summary>
  <p className="muted">Para entender mensagens de voz do WhatsApp e Telegram, conecte uma conta Groq. Não há cobrança pelo Desapega, mas o uso externo só é adequado se sua conta realmente estiver no plano gratuito. Não habilite faturamento. Sem a conexão, envie as informações por texto.</p>
  <a href={signup} target="_blank" rel="noopener noreferrer">Criar conta e chave no Groq</a>
  <label className="field">Chave do Groq<input className="input" type="password" autoComplete="off" spellCheck={false} value={key} onChange={e=>setKey(e.target.value)} placeholder="Cole a chave aqui" disabled={busy}/></label>
  <label className="row"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Autorizo enviar áudios do vendedor à Groq para transcrição. Um áudio pode conter preço ou limite de negociação.</label>
  <label className="row"><input type="checkbox" checked={free} onChange={e=>setFree(e.target.checked)}/>Confirmo que minha conta está no plano gratuito sem faturamento habilitado.</label>
  <div className="row">
   <button type="button" className="btn btn-primary" disabled={busy||!consent||!free||!key} onClick={()=>perform(()=>api.groqSpeechConnect({apiKey:key,consent,freePlanAttested:free}))}>{busy?'Verificando...':'Conectar voz'}</button>
   <button type="button" className="btn" disabled={busy||!status?.configured} onClick={()=>perform(()=>api.groqSpeechDisconnect())}>Desconectar</button>
  </div>
  {status&&<p className="muted" role="status">{status.configured?'Chave salva localmente':'Sem conexão'} · {status.dailyRequests}/{status.dailyRequestLimit} transcrições hoje, {status.dailySeconds}/{status.dailySecondsLimit} segundos. Plano gratuito declarado por você; não confirmado pelo provedor.</p>}
  {note&&<p role="status">{note}</p>}
 </details>;
}
