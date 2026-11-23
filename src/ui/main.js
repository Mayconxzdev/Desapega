const $=(s)=>document.querySelector(s);
let snapshot=null;
const escapeHtml=(v)=>String(v??'').replace(/[&<>"']/g,(x)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const brl=(cents)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100);
const stamp=(v)=>v?new Date(v).toLocaleString('pt-BR'):'—';
const labels={draft:'Rascunho local',prepared:'Preparado',queued:'Na fila',running:'Executando',failed:'Falhou',reviewed:'Revisada',
  complete:'Concluída',recording:'Gravando',olx:'OLX',facebook:'Facebook',lab:'Laboratório'};
function toast(message,isError=false){const el=$('#flash');el.textContent=message;el.className='flash'+(isError?' error':'');setTimeout(()=>{if(el.textContent===message)el.classList.add('hidden');},8500);}
async function api(route,options={}){
  const r=await fetch(route,{headers:{'content-type':'application/json'},...options});
  let body;try{body=await r.json();}catch{body={error:'Resposta inválida'};}
  if(!r.ok)throw new Error(body.error || `Falha HTTP ${r.status}`);
  return body;
}
async function send(route,data={}){return api(route,{method:'POST',body:JSON.stringify(data)});}
async function refresh(){
  snapshot=await api('/api/overview');
  $('#stat-products').textContent=snapshot.products.length;
  $('#stat-listings').textContent=snapshot.listings.length;
  $('#stat-skills').textContent=snapshot.skills.length;
  $('#stat-jobs').textContent=snapshot.jobs.length;
  $('#products-list').innerHTML=snapshot.products.length?snapshot.products.map(p=>`<div class="item"><div><strong>${escapeHtml(p.title)}</strong><small>${brl(p.priceCents)} · ${escapeHtml(p.condition||'Estado não informado')} · ${p.photos.length} foto(s)</small></div><div class="actions"><button class="small-btn" data-prepare="${p.id}">Preparar OLX + Facebook</button></div></div>`).join(''):'<p class="empty">Nenhum produto cadastrado.</p>';
  $('#listings-list').innerHTML=snapshot.listings.length?snapshot.listings.map(l=>`<div class="item"><div><strong>${escapeHtml(labels[l.platform]||l.platform)} · ${escapeHtml(l.data.title)}</strong><small>${brl(l.data.priceCents)}</small><span class="pill-status">${escapeHtml(labels[l.status]||l.status)}</span></div></div>`).join(''):'<p class="empty">Nenhum rascunho preparado.</p>';
  $('#jobs-list').innerHTML=snapshot.jobs.length?snapshot.jobs.slice(0,12).map(j=>`<div class="item"><div><strong>Preparação ${escapeHtml(labels[j.platform]||j.platform)}</strong><small>${stamp(j.updatedAt)} ${escapeHtml(j.error||'')}</small><span class="pill-status ${j.status==='failed'?'warning':''}">${escapeHtml(labels[j.status]||j.status)}</span></div></div>`).join(''):'<p class="empty">Nenhuma tarefa.</p>';
  $('#skills-list').innerHTML=snapshot.skills.length?snapshot.skills.map(s=>`<div class="item"><div><strong>${escapeHtml(labels[s.platform]||s.platform)} · ${escapeHtml(s.operation)} · v${s.version}</strong><small>${s.steps.length} etapas registradas · ${stamp(s.createdAt)}</small><span class="pill-status ${s.status==='draft'?'warning':''}">${s.status==='draft'?'Revisão necessária':'Revisada'}</span></div><div class="actions">${s.status==='draft'?`<button class="small-btn" data-review="${s.id}">Marcar revisada</button>`:''}<button class="small-btn" data-inspect="${s.id}">Inspecionar passos</button>${s.platform==='lab'&&s.status==='reviewed'?`<button class="small-btn" data-replay="${s.id}">Reproduzir no laboratório</button>`:''}</div></div>`).join(''):'<p class="empty">Nenhuma habilidade gravada ainda. Comece pelo laboratório.</p>';
  $('#audit-list').innerHTML=snapshot.audit.length?snapshot.audit.slice(0,20).map(a=>`<div class="audit-row"><span>${stamp(a.createdAt)}</span><strong>${escapeHtml(a.action)}</strong></div>`).join(''):'<p class="empty">Sem eventos registrados.</p>';
  $('#recording-status').innerHTML=snapshot.teachSessions.length?snapshot.teachSessions.map(s=>`<div class="notice"><strong>Gravando ${escapeHtml(labels[s.platform]||s.platform)}</strong><div>${s.stepsRecorded} eventos capturados</div><button class="small-btn" data-stop="${s.runId}">Concluir e salvar habilidade</button></div>`).join(''):'<p class="hint">Nenhuma gravação ativa.</p>';
}
async function upload(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Apenas JPG, PNG ou WEBP.');
  if(file.size>5*1024*1024)throw new Error(`Foto ${file.name} ultrapassa 5 MB.`);
  const base64=await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);
  });
  return send('/api/uploads',{name:file.name,mime:file.type,base64});
}
$('#product-form').addEventListener('submit',async(e)=>{
  e.preventDefault();const btn=e.target.querySelector('[type=submit]');btn.disabled=true;
  try{
    const f=new FormData(e.target);const files=[...$('#photos').files];
    if(files.length>6)throw new Error('Limite de 6 fotos por cadastro.');
    const photos=[];for(const file of files){const result=await upload(file);photos.push(result.url);}
    const p=await send('/api/products',{title:f.get('title'),price:Number(f.get('price')),description:f.get('description'),condition:f.get('condition'),location:f.get('location'),photos});
    await send('/api/jobs/prepare',{productId:p.id,platforms:['olx','facebook']});
    await send('/api/jobs/run');e.target.reset();toast('Produto salvo e dois rascunhos locais preparados.');await refresh();
  }catch(error){toast(error.message,true)}finally{btn.disabled=false;}
});
$('#teach-form').addEventListener('submit',async(e)=>{
  e.preventDefault();const f=new FormData(e.target);const btn=e.target.querySelector('button');btn.disabled=true;
  try {const run=await send('/api/teach/start',{platform:f.get('platform'),operation:f.get('operation')});
    toast(`Gravação iniciada no navegador (${run.platform}). Após demonstrar, clique em "Concluir".`,false);await refresh();
  }catch(error){toast(error.message,true)}finally{btn.disabled=false;}
});
document.addEventListener('click',async(e)=>{
  const el=e.target.closest('button[data-prepare],button[data-review],button[data-inspect],button[data-replay],button[data-stop]');
  if(!el)return;el.disabled=true;
  try {
    if(el.dataset.prepare){await send('/api/jobs/prepare',{productId:el.dataset.prepare});await send('/api/jobs/run');toast('Rascunhos preparados ou reaproveitados sem duplicação.');}
    if(el.dataset.review){await send(`/api/skills/${el.dataset.review}/review`);toast('Habilidade marcada como revisada. Uso externo continua bloqueado.');}
    if(el.dataset.inspect){const skill=snapshot.skills.find(s=>s.id===el.dataset.inspect);alert(JSON.stringify(skill?.steps??[],null,2));}
    if(el.dataset.stop){const result=await send('/api/teach/stop',{runId:el.dataset.stop});toast(`Gravação salva: ${result.stepsRecorded} passos. Revise antes de reproduzir.`);}
    if(el.dataset.replay){const skill=snapshot.skills.find(s=>s.id===el.dataset.replay);
      const product=snapshot.products[0];
      const params=product?{title:product.title,price:product.price,description:product.description,photos:product.photos,
        condition:product.condition,location:product.location}:{title:'iPhone de teste',price:1900,description:'Anúncio simulado',photos:[]};
      const r=await send('/api/lab/replay',{skillId:skill.id,params});toast(`Reprodução: ${r.status}. ${r.labEvidence||'Verificação pendente'}`);
    }
    await refresh();
  }catch(error){toast(error.message,true);el.disabled=false;}
});
$('#refresh-btn').addEventListener('click',()=>refresh().catch(e=>toast(e.message,true)));
$('#run-jobs').addEventListener('click',async()=>{try{await send('/api/jobs/run');await refresh();toast('Fila local processada.');}catch(e){toast(e.message,true);}});
refresh().catch(e=>toast('Não foi possível carregar o painel: '+e.message,true));
