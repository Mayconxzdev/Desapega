import React,{useEffect,useState} from 'react';
import {api} from '../api.js';

const names={stagehand:'Stagehand',midscene:'Midscene',browseruse:'Browser Use',skyvern:'Skyvern',marketplace:'Marketplace Lister MCP',browserlearn:'BrowserLearn MCP'};
const labels={externalObserversEnabled:'Permitir observadores opcionais no laboratório (requer broker verificado)',localMcpEnabled:'Permitir MCP local e compilador BrowserLearn',flauiEnabled:'Permitir FlaUI no diálogo de arquivos do laboratório'};
const isFillOnly=skill=>skill?.platform==='lab'&&skill.steps?.length>0&&skill.steps.every(step=>step.kind==='fill'&&!step.critical&&['title','price','description'].includes(step.input)&&step.selector?.css==='#lab-'+step.input);

export function LabIntegrationsPanel({skills,onRefresh}){
 const [status,setStatus]=useState(null),[controls,setControls]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[selected,setSelected]=useState(''),[probe,setProbe]=useState({});
 const candidates=skills.filter(isFillOnly);
 const skill=candidates.find(s=>s.id===selected);
 const observersBlocked=Object.values(status?.observers||{}).some(info=>info.transport==='blocked-no-attested-transport');
 async function refresh(){const data=await api.integrationStatus();setStatus(data);setControls(data.controls);}
 useEffect(()=>{refresh().catch(e=>setError(e.message));},[]);
 async function run(fn){if(busy)return;setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 function downloadJson(data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const anchor=document.createElement('a');anchor.href=url;anchor.download='desapega-uivision-lab.json';document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section className="card stack">
  <div className="row" style={{justifyContent:'space-between'}}><h3 className="card-title">Integrações complementares — laboratório</h3><button className="btn btn-sm" disabled={busy} onClick={()=>run(refresh)}>Atualizar</button></div>
  <p className="muted" style={{fontSize:12,margin:0}}>Os complementos são opcionais. Instalação detectada não significa homologação. Nenhum desses controles libera publicação ou atendimento em contas reais.</p>
  {error&&<div className="alert alert-danger" role="alert">{error}</div>}
  {message&&<div className="alert alert-info" role="status">{message}</div>}
  {observersBlocked&&<div className="alert alert-info" role="status">Os observadores opcionais estão bloqueados até existir um broker local verificável para o runtime. Nenhum prompt será enviado diretamente ao Ollama padrão por esses SDKs.</div>}
  {!status||!controls?<span className="muted">Estado indisponível.</span>:<>
   <div className="table-wrap"><table><thead><tr><th>Complemento</th><th>Instalação</th><th>Autorização</th><th>Teste local</th></tr></thead><tbody>
    {Object.entries({...status.observers,...status.mcp}).map(([id,info])=>{const blocked=info.transport==='blocked-no-attested-transport';return <tr key={id}><td>{names[id]||id} {info.version}</td><td>{info.installed?'Detectada':'Ausente'}</td><td>{blocked?'Bloqueada: broker ausente':info.enabled?'Laboratório':'Desativada'}</td><td>{Object.hasOwn(status.mcp,id)?<button className="btn btn-sm" disabled={busy||!info.installed||!info.enabled} onClick={()=>run(async()=>{setProbe(p=>({...p,[id]:'Executando'}));try{const r=await api.integrationProbe(id);setProbe(p=>({...p,[id]:r.ok?'Sondagem aprovada':'Falhou'}));}catch(e){setProbe(p=>({...p,[id]:'Falhou'}));throw e;}})}>{probe[id]||'Testar MCP'}</button>:blocked?'Bloqueado até transporte verificado':'Benchmark externo separado'}</td></tr>})}
    <tr><td>FlaUI</td><td>{status.flaui.installed?'Binário verificado':status.flaui.supported?'Ausente':'Windows necessário'}</td><td>{status.controls.flauiEnabled?'Laboratório':'Desativada'}</td><td>Teste de laboratório aprovado; destino pendente</td></tr>
    <tr><td>Extensão própria</td><td>Gerenciada pelo Desapega</td><td>{status.extension.enabled?'Permitida':'Desativada'}</td><td>Homologação no navegador</td></tr>
    <tr><td>UI.Vision</td><td>Exportador integrado</td><td>Somente laboratório</td><td>Execução externa necessária</td></tr>
   </tbody></table></div>
   <div className="muted" style={{fontSize:12}}>Modelo: {status.model.tag||'Nenhum verificado'} • {status.model.visionBenchmarkRecorded?'Benchmark visual registrado (identidade atual conferida na execução)':'Benchmark visual não registrado'}</div>
   {Object.entries(labels).map(([key,label])=><label key={key} className="row"><input type="checkbox" disabled={busy||(key==='externalObserversEnabled'&&observersBlocked)} checked={controls[key]===true} onChange={e=>setControls(c=>({...c,[key]:e.target.checked}))}/>{label}</label>)}
   <button className="btn" disabled={busy} onClick={()=>run(async()=>{await api.integrationConfig(controls);await refresh();setMessage('Autorizações de laboratório salvas.');})}>Salvar autorizações</button>
   <div className="stack">
    <strong>Procedimento sintético de preenchimento</strong>
    <button className="btn btn-sm" disabled={busy} onClick={()=>run(async()=>{const draft=await api.createLabSkill();setSelected(draft.id);await onRefresh();setMessage('Rascunho criado. Revise e aprove na tabela de procedimentos.');})}>Criar rascunho de laboratório</button>
    <select className="select" aria-label="Procedimento de laboratório" disabled={busy} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Selecione um procedimento</option>{candidates.map(s=><option key={s.id} value={s.id}>v{s.version} — {s.status} — {s.id.slice(0,8)}</option>)}</select>
    <div className="row" style={{flexWrap:'wrap'}}>
     <button className="btn btn-sm" disabled={busy||!skill||!status.mcp.browserlearn?.installed||!status.controls.localMcpEnabled} onClick={()=>run(async()=>{const result=await api.compileBrowserLearn(skill.id);const draft=await api.importBrowserLearn(result.workflow);setSelected(draft.id);await onRefresh();setMessage('BrowserLearn compilou um novo rascunho. Revise antes de executar.');})}>Compilar com BrowserLearn</button>
     <button className="btn btn-sm" disabled={busy||skill?.status!=='reviewed'} onClick={()=>run(async()=>{downloadJson(await api.exportUiVision(skill.id));setMessage('Macro sintética exportada. Importe no UI.Vision para testar.');})}>Exportar macro UI.Vision</button>
    </div>
   </div>
  </>}
 </section>;
}
