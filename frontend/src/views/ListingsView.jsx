import React, { useState } from 'react';
import { ExternalLink, PauseCircle, CheckSquare } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function ListingsView({ listings, products, onRefresh }) {
  const [busyId, setBusyId] = useState('');
  const [err, setErr] = useState('');
  const [assisted, setAssisted] = useState(null);
  const [copied, setCopied] = useState('');
  const [editing,setEditing]=useState(null);
  const [notice,setNotice]=useState('');

  const productMap = new Map((products || []).map((p) => [p.id, p]));

  async function handlePause(id) {
    setBusyId(id);
    setErr('');
    try {
      await api.pauseListing(id);
      await onRefresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleResume(id){setBusyId(id);setErr('');try{await api.resumeListing(id);await onRefresh();}catch(e){setErr(e.message);}finally{setBusyId('');}}
  async function saveEdit(e){
    e.preventDefault();setBusyId(editing.id);setErr('');setNotice('');
    try{const patch={};const cents=Math.round(Number(String(editing.price).replace(',','.'))*100);if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Preço inválido.');
      if(editing.title!==editing.original.title)patch.title=editing.title;
      if(editing.description!==editing.original.description)patch.description=editing.description;
      if(cents!==editing.original.priceCents)patch.priceCents=cents;
      if(!Object.keys(patch).length)throw Error('Nenhuma alteração informada.');
      const result=await api.editListing(editing.id,patch);setNotice(result.job?'Edição solicitada; aguardando confirmação externa.':'Rascunho atualizado.');setEditing(null);await onRefresh();
    }catch(error){setErr(error.message);}finally{setBusyId('');}
  }
  async function handleSold(id) {
    if(!window.confirm('Confirma que a venda foi concluída? Isso encerra o atendimento e solicita a baixa dos anúncios vinculados.'))return;
    setBusyId(id);
    setErr('');
    try {
      await api.markListingSold(id);
      await onRefresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleRunJobs() {
    setBusyId('__queue__');
    setErr('');
    setNotice('');
    try {
      const results = await api.runJobs();
      const count = Array.isArray(results) ? results.length : 0;
      setNotice(count > 0 ? `Fila processada: ${count} tarefa(s).` : 'Fila verificada: nenhuma tarefa pendente.');
      await onRefresh();
    } catch (e) {
      setErr(e.message || 'Falha ao processar fila.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="card stack">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <h3 className="card-title">Anúncios na OLX e Facebook ({listings.length})</h3>
        <button className="btn btn-sm" type="button" disabled={busyId === '__queue__'} onClick={handleRunJobs}>
          Processar fila
        </button>
      </div>
      {err && <div className="alert alert-danger" role="alert">{err}</div>}
      {notice&&<div className="alert alert-info" role="status">{notice}</div>}
      {editing&&<form className="card stack" onSubmit={saveEdit}>
        <h3 className="card-title">Editar anúncio — {editing.platform.toUpperCase()}</h3>
        <label>Título<input className="input" required maxLength={90} value={editing.title} onChange={e=>setEditing({...editing,title:e.target.value})}/></label>
        <label>Descrição<textarea className="input" required rows={4} maxLength={6000} value={editing.description} onChange={e=>setEditing({...editing,description:e.target.value})}/></label>
        <label>Preço (R$)<input className="input" required inputMode="decimal" value={editing.price} onChange={e=>setEditing({...editing,price:e.target.value})}/></label>
        <p className="muted">Nenhum destaque pago será contratado. O estado externo só é alterado no painel quando confirmado pela plataforma.</p>
        <div className="row"><button className="btn btn-primary" disabled={busyId===editing.id}>Solicitar alteração</button><button className="btn" type="button" onClick={()=>setEditing(null)}>Cancelar</button></div>
      </form>}
      {assisted && <section className="card stack" aria-label="Pacote de publicação assistida">
        <div className="row" style={{justifyContent:'space-between'}}>
          <strong>Publicação assistida — {assisted.platform.toUpperCase()}</strong>
          <button className="btn btn-sm" onClick={()=>{setAssisted(null);setCopied('');}}>Fechar pacote</button>
        </div>
        <div className="alert alert-info">Este pacote não publica nem modifica sua conta. Confira os dados, abra a plataforma e conclua pelo seu navegador. O Desapega não marcará o anúncio como publicado sem confirmação.</div>
        {[['Título',assisted.data.title],['Preço (R$)',Number.isSafeInteger(assisted.data.priceCents)?(assisted.data.priceCents/100).toFixed(2).replace('.',','):''],['Descrição',assisted.data.description]].map(([label,value])=>{
          const copyBtnLabel = label === 'Preço (R$)' ? 'Copiar preço (R$)' : `Copiar ${label.toLowerCase()}`;
          return <div key={label} className="stack">
          <label>{label}</label>
          <div className="row"><textarea className="input" readOnly value={value||''} rows={label==='Descrição'?4:1} style={{flex:1}}/>
          <button className="btn btn-sm" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(value||'');setCopied(label+' copiado.');}catch{setCopied('Selecione o texto e copie manualmente.');}}}>{copyBtnLabel}</button></div>
        </div>;})}
        {copied&&<span role="status">{copied}</span>}
        <div className="row" style={{flexWrap:'wrap'}}>
          {(assisted.data.photos||[]).filter(u=>typeof u==='string'&&/^\/api\/media\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(u)).map((u,i)=><a key={u} href={u} download className="btn btn-sm">Salvar foto {i+1}</a>)}
        </div>
        <p className="muted">Abra a página oficial pelo navegador habitual:</p>
        <textarea readOnly className="input" aria-label="URL oficial da plataforma" rows={1} value={assisted.platform==='olx'?'https://www.olx.com.br/anunciar':'https://www.facebook.com/marketplace/create/item'}/>
      </section>}
      <div className="table-scroll table-wrap">
        <table>
          <thead>
            <tr>
              <th>Produto</th>
              <th>Plataforma</th>
              <th>Status</th>
              <th>URL / Erro</th>
              <th>Atualizado</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {listings.length === 0 ? (
              <tr><td colSpan={6} className="muted">Nenhum anúncio criado ainda.</td></tr>
            ) : (
              listings.map((l) => {
                const prodId = l.productId ?? l.product_id;
                const prod = productMap.get(prodId);
                const extUrl = l.externalUrl ?? l.url;
                const errText = l.lastError ?? l.last_error;
                const updated = l.updatedAt ?? l.updated_at;
                return (
                  <tr key={l.id}>
                    <td><strong>{prod?.title || prodId}</strong></td>
                    <td style={{ textTransform: 'uppercase', fontWeight: 600 }}>{l.platform}</td>
                    <td><StatusBadge status={l.status} />{l.availabilityRequest&&l.availabilityRequest.availability!==(l.status==='published'?'active':l.status)&&<div className="muted">Solicitado: {l.availabilityRequest.availability}</div>}{l.editRequest?.jobId&&Object.entries(l.editRequest.patch||{}).some(([k,v])=>l.data?.[k]!==v)&&<div className="muted">Edição pendente</div>}{l.confirmedSold&&<div>Venda confirmada localmente</div>}</td>
                    <td>
                      {extUrl ? (
                        <a href={extUrl} target="_blank" rel="noreferrer" className="row" style={{ gap: 4 }}>
                          Abrir anúncio <ExternalLink size={13} />
                        </a>
                      ) : errText ? (
                        <span style={{ color: 'var(--danger)' }}>{errText}</span>
                      ) : (
                        <span className="muted">Rascunho local</span>
                      )}
                    </td>
                    <td className="muted">{formatDateTime(updated)}</td>
                    <td>
                      <div className="row">
                        {!l.confirmedSold && l.status !== 'sold' && ['olx','facebook'].includes(l.platform) && !extUrl && l.data?.title && <button className="btn btn-sm" type="button" onClick={()=>{setCopied('');setAssisted({platform:l.platform,data:l.data});}}>Preparar publicação</button>}
                        {!l.confirmedSold&&l.status!=='sold'&&<button className="btn btn-sm" disabled={busyId===l.id} onClick={()=>{const original={title:l.data?.title||prod?.title||'',description:l.data?.description||prod?.description||'',priceCents:l.data?.priceCents??prod?.priceCents??0};setEditing({id:l.id,platform:l.platform,original,title:original.title,description:original.description,price:(original.priceCents/100).toFixed(2).replace('.',',')});}}>Editar</button>}
                        {!l.confirmedSold&&l.status!=='sold'&&(l.status==='paused'?<button className="btn btn-sm" disabled={busyId===l.id} onClick={()=>handleResume(l.id)}>Retomar</button>:<button className="btn btn-sm" disabled={busyId === l.id} onClick={() => handlePause(l.id)}><PauseCircle size={13} /> Pausar</button>)}
                        <button className="btn btn-sm btn-primary" disabled={busyId === l.id||l.confirmedSold||l.status==='sold'} onClick={() => handleSold(l.id)}>
                          <CheckSquare size={13} /> Vendido
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
