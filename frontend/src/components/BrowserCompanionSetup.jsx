import React, {useEffect,useState} from 'react';
import {api} from '../api.js';

const display={brave:'Brave',chrome:'Google Chrome',msedge:'Microsoft Edge'};
function readableTab(url){
  try{
    const u=new URL(url);
    return u.hostname.endsWith('olx.com.br')?'olx':u.hostname==='www.facebook.com'&&u.pathname.startsWith('/marketplace')?'facebook':null;
  }catch{return null;}
}
export function BrowserCompanionSetup({compact=false}){
  const [setup,setSetup]=useState(null);
  const [bridge,setBridge]=useState(null);
  const [probe,setProbe]=useState(null);
  const [olx,setOlx]=useState('');
  const [facebook,setFacebook]=useState('');
  const [autoOpen,setAutoOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [prepared,setPrepared]=useState(false);
  async function load({keepChoice=false}={}){
    const [s,b]=await Promise.all([api.getCompanionSetup(),api.getExtensionStatus()]);
    setSetup(s);setBridge(b);
    if(!keepChoice){
      setOlx(s.choices?.olx||'');
      setFacebook(s.choices?.facebook||'');
      setAutoOpen(s.choices?.autoOpen===true);
      setPrepared(Boolean(s.choices?.olx&&s.choices?.facebook));
    }
  }
  useEffect(()=>{let active=true;Promise.all([api.getCompanionSetup(),api.getExtensionStatus()])
    .then(([s,b])=>{if(!active)return;setSetup(s);setBridge(b);
      setOlx(s.choices?.olx||'');
      setFacebook(s.choices?.facebook||'');
      setAutoOpen(s.choices?.autoOpen===true);
      setPrepared(Boolean(s.choices?.olx&&s.choices?.facebook));
    }).catch(()=>{if(active)setError('Não foi possível detectar os navegadores. Confira o Desapega.');});
    return()=>{active=false};},[]);
  async function perform(fn){
    if(busy)return;
    setBusy(true);setMessage('');setError('');
    try{await fn();}catch(e){setError(e?.message||'Não foi possível completar a preparação.');}
    finally{setBusy(false);}
  }
  async function prepare(){
    await perform(async()=>{
      await api.prepareCompanion({olx,facebook,autoOpen,confirm:true});
      await load({keepChoice:false});
      setPrepared(true);
      setMessage('Host preparado no(s) navegador(es) selecionado(s). Agora autorize carregar a extensão no navegador e abra as contas.');
    });
  }
  async function open(browser,kind){
    await perform(async()=>{
      await api.openCompanionBrowser({browser,kind});
      if(kind==='extensions')setMessage('Na página aberta, ative o modo desenvolvedor, escolha Carregar sem compactação e selecione a pasta abaixo.');
      else setMessage('Página oficial aberta no navegador selecionado. Entre na sua conta se necessário; a extensão sincronizará as abas automaticamente.');
      await load({keepChoice:true});
    });
  }
  async function copyFolder(){
    await perform(async()=>{
      if(!setup?.extensionDir)throw Error('Pasta da extensão não encontrada.');
      await navigator.clipboard.writeText(setup.extensionDir);
      setMessage('Caminho copiado. Na seleção de pastas do navegador, cole-o e confirme.');
    });
  }
  async function openBoth(){
    await perform(async()=>{
      const browsers={olx,facebook};
      const result=await Promise.allSettled(['olx','facebook'].map(kind=>
        api.openCompanionBrowser({browser:browsers[kind],kind})));
      if(result.some(x=>x.status==='rejected'))throw Error('Não foi possível abrir uma das contas. Confira os navegadores selecionados.');
      setMessage('OLX e Facebook abertos nos navegadores escolhidos. Faça login onde necessário; o Companion sincroniza sem exigir o botão de sincronização.');
      await load({keepChoice:true});
    });
  }
  async function probeTabs(){
    await perform(async()=>{
      const result=await api.probeExtension();
      setProbe(result);
      await load({keepChoice:true});
      setMessage('Consulta somente de leitura concluída. Campo observado não comprova login nem publicação.');
    });
  }
  const browsers=setup?.detectedBrowsers||[];
  const configured=prepared&&Boolean(setup?.choices?.olx&&setup?.choices?.facebook);
  const clients=Array.isArray(bridge?.activeClients)?bridge.activeClients:[];
  const tabs=clients.flatMap(c=>Array.isArray(c.marketplaceTabs)?c.marketplaceTabs:[]);
  const observed=new Set(tabs.map(t=>readableTab(t.url)));
  // Uma instalação em Brave e outra em Chrome são legítimas: uma ponte por navegador escolhido.
  const expectedClients=new Set([olx,facebook].filter(Boolean)).size;
  const duplicates=clients.filter(c=>c.extensionId===setup?.expectedExtensionId).length>expectedClients;
  const legacyClients=clients.some(c=>c.extensionId&&c.extensionId!==setup?.expectedExtensionId);
  const identityUnverified=clients.some(c=>!c.extensionId);
  return <section className="card stack" aria-label="Preparação automática dos navegadores">
    <strong>Meus navegadores e Companion</strong>
    <p className="muted">Escolha o navegador onde usa cada conta. O Desapega detecta o que já está instalado, prepara a comunicação local e guarda sua escolha. O navegador exige que você aprove o carregamento da extensão uma vez.</p>
    {browsers.length===0&&<p role="alert">Nenhum Brave, Chrome ou Edge detectado. Instale um navegador compatível para usar o Companion.</p>}
    <div className="grid-2">
      <label className="field">Onde uso a OLX?
        <select className="input" value={olx} disabled={busy||!browsers.length}
          onChange={e=>{setOlx(e.target.value);setPrepared(false);setProbe(null)}}>
          <option value="">Selecione navegador com sua conta</option>
          {browsers.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      <label className="field">Onde uso o Facebook?
        <select className="input" value={facebook} disabled={busy||!browsers.length}
          onChange={e=>{setFacebook(e.target.value);setPrepared(false);setProbe(null)}}>
          <option value="">Selecione navegador com sua conta</option>
          {browsers.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
    </div>
    <label className="row"><input type="checkbox" checked={autoOpen} disabled={busy}
      onChange={e=>{setAutoOpen(e.target.checked);setPrepared(false)}}/>
      Abrir automaticamente minhas páginas de venda ao iniciar o Desapega (precisa do navegador e do PC ligados).
    </label>
    <button className="btn btn-primary" type="button" disabled={busy||!olx||!facebook} onClick={prepare}>
      {busy?'Preparando…':'Preparar e salvar meus navegadores'}
    </button>
    {configured&&<div className="stack">
      <p className="muted">Extensão com ID estável: <code>{setup.expectedExtensionId}</code>. Não precisa copiar o ID do navegador nem digitar dados técnicos.</p>
      <div className="row" style={{flexWrap:'wrap'}}>
        {[...new Set([olx,facebook])].map(id=><button type="button" className="btn" key={id}
          disabled={busy} onClick={()=>open(id,'extensions')}>
          Instalar Companion no {display[id]}
        </button>)}
        <button type="button" className="btn" disabled={busy} onClick={copyFolder}>Copiar pasta da extensão</button>
      </div>
      <code style={{overflowWrap:'anywhere'}}>{setup.extensionDir}</code>
      <p className="muted">No navegador: ative <strong>Modo do desenvolvedor</strong>, clique em <strong>Carregar sem compactação</strong> e selecione essa pasta. Autorize o acesso solicitado. Não alteramos políticas do Chrome, Edge ou Brave.</p>
      <div className="row" style={{flexWrap:'wrap'}}>
        <button className="btn btn-primary" type="button" disabled={busy} onClick={openBoth}>Abrir OLX e Facebook escolhidos</button>
        <button className="btn" type="button" disabled={busy} onClick={()=>perform(()=>load({keepChoice:true}))}>Verificar conexão</button>
        <button className="btn" type="button" disabled={busy||!bridge?.connected} onClick={probeTabs}>Testar acesso OLX e Facebook (somente leitura)</button>
      </div>
    </div>}
    {probe?.checks?.length>0&&<div className="stack" role="status" aria-label="Resultado do último teste das abas">
      <strong>Último teste das abas (somente leitura)</strong>
      {probe.checks.map(item=><div className="muted" key={item.platform}>
        {item.platform==='olx'?'OLX':'Facebook Marketplace'}: {item.state==='page_observable'?'Extensão leu '+String(item.fieldCount??0)+' campos, sem comprovação de login ou anúncio':item.state==='external_restriction'?'A plataforma restringiu o acesso':'A aba ainda não respondeu ao teste'}
      </div>)}
    </div>}
    {(duplicates||legacyClients||identityUnverified)&&<p className="alert alert-danger" role="alert">Há uma extensão antiga, duplicada ou sem identidade verificável comunicando com o Desapega. Abra a página de extensões do navegador escolhido, remova a versão antiga, recarregue somente o Companion instalado desta pasta e verifique novamente. Não executaremos duas pontes em paralelo.</p>}
    <div className="muted" role="status">
      {browsers.map(x=><div key={x.id}>{x.label}: {setup.browserRegistration?.[x.id]?'host registrado':'ainda sem host registrado'}</div>)}
      <div>Extensão comunicando: {bridge?.connected?'sim':'não'}. Abas observadas: OLX {observed.has('olx')?'sim':'não'}, Facebook {observed.has('facebook')?'sim':'não'}.</div>
      <small>Host registrado ou aba observada não comprovam login, publicação, leitura de conversa ou venda. Se o site bloquear o acesso, será necessária resolução legítima.</small>
    </div>
    {message&&<p role="status" className="alert alert-info">{message}</p>}
    {error&&<p role="alert" className="alert alert-danger">{error}</p>}
  </section>;
}
