// Independent, read-only form inventory, including open shadow roots through Playwright.
const normalize=value=>String(value||'').replace(/([a-z])([A-Z])/g,'$1 $2').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const sensitive=/\b(senha|password|token|otp|cpf|rg|cnh|cvv|cartao|card|pix|payment|pagamento|email|telefone|phone|endereco residencial)\b/i;
const aliases=Object.freeze({
 title:['titulo','title','nome do produto','nome do aparelho','nome do anuncio','titulo do anuncio'],
 price:['preco','price','valor','valor do anuncio','preco do produto','preco de venda','valor de venda','preco em reais','preco r'],
 description:['descricao','description','detalhes','detalhes do produto','descricao do anuncio','sobre o produto'],
 location:['localizacao','location','cidade','bairro','cidade do anuncio'],
 condition:['condicao','condition','estado do aparelho','estado do produto','estado de conservacao'],
 photos:['fotos','photos','imagens','adicionar fotos','imagens do produto','foto','imagem','arquivo de imagem','photo','image file'],
 category:['categoria','category','categoria do produto'],
 brand:['marca','brand','marca do aparelho'],
});
const negative={price:/\b(minimo|maximo|minimum|maximum|frete|shipping|desconto|discount|parcela|installment|custo|cost|original|parcelado)\b/,location:/\b(residencial|residential|rua|street|numero|number|cep|postal)\b/};

// Executed in the browser; no field values, options, buyer messages or cookies are collected.
export function inspectFields(elements,kind){
 const allowNoCss=typeof kind==='object'&&kind?.allowNoCss===true;
 if(typeof kind==='object')kind=kind.kind;
 if(elements.length>300)return [];
 const fields=[];
 const safeId=v=>typeof v==='string'&&/^[a-zA-Z_][\w-]{0,80}$/.test(v);
 for(const el of elements){
  const tag=el.tagName.toLowerCase(),type=String(el.type||'').toLowerCase();
  if(el.disabled||el.readOnly||el.getAttribute('aria-disabled')==='true'||el.getAttribute('aria-readonly')==='true'||el.closest('[inert],[aria-hidden="true"]'))continue;
  const isAriaSelect=el.getAttribute('role')==='combobox'||el.getAttribute('aria-haspopup')==='listbox';
  if(kind==='fill'&&!(tag==='textarea'||tag==='input'&&['text','number','search',''].includes(type)||el.isContentEditable))continue;
  if(kind==='select'&&tag!=='select'&&!isAriaSelect)continue;
  if(kind==='upload'&&!(tag==='input'&&type==='file'))continue;
  if(kind!=='upload'&&(!el.getClientRects().length||el.closest('[hidden]')))continue;
  const root=el.getRootNode();
  const labels=Array.from(el.labels||[],l=>l.textContent||'');
  for(const id of (el.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean)){
   const label=root.getElementById?.(id);if(label)labels.push(label.textContent||'');
  }
  const human=[...labels,el.getAttribute('aria-label'),el.getAttribute('placeholder')].filter(Boolean).map(s=>s.trim().slice(0,100));
  const technical=[el.id,el.getAttribute('name'),el.getAttribute('data-testid')].filter(safeId);
  const meta=[...human,...technical,el.getAttribute('autocomplete')||''].join(' ');
  if(/senha|password|one-time-code|token|\bcpf\b|\bcn[h]\b|\bcvv\b|cart[aã]o|credit.card|\bcc-|\bpix\b|payment|pagamento|e.?mail|telefone|phone|street-address|postal-code|endere[cç]o residencial/i.test(meta))continue;
  let css=null;
  if(safeId(el.id))css='#'+el.id;
  else if(safeId(el.getAttribute('data-testid')))css='[data-testid='+JSON.stringify(el.getAttribute('data-testid'))+']';
  else if(safeId(el.getAttribute('name')))css=tag+'[name='+JSON.stringify(el.getAttribute('name'))+']';
  else for(const attr of ['aria-label','placeholder']){
   const value=el.getAttribute(attr);
   if(value&&/^[-_\p{L} ]{1,100}$/u.test(value)){css=tag+'['+attr+'='+JSON.stringify(value)+']';break;}
  }
  // A native wrapping label or aria-labelledby may identify a field with no
  // useful attribute. Derive a bounded structural selector only in light DOM;
  // semantic identity and whole-form uniqueness are still checked independently.
  if(!css&&human.length&&root===el.ownerDocument){
   const parts=[];let node=el;
   while(node&&node.nodeType===1&&parts.length<16){
    const name=node.tagName.toLowerCase(),parent=node.parentElement;
    if(!/^[a-z][a-z0-9-]{0,50}$/.test(name))break;
    if(!parent){if(name==='html')css=[name,...parts.reverse()].join(' > ');break;}
    const siblings=Array.from(parent.children).filter(s=>s.tagName===node.tagName);
    parts.push(name+':nth-of-type('+(siblings.indexOf(node)+1)+')');node=parent;
   }
   if(css&&css.length>512)css=null;
  }
  if(css||allowNoCss)fields.push({css:css||'__identity__',human,technical,tag,type});
 }
 return fields;
}
export function chooseObservedField(fields,step){
 if(step?.critical||!['fill','select','upload'].includes(step?.kind)||!Array.isArray(fields))return null;
 const hints=[step.selector?.label,step.selector?.name,step.selector?.placeholder,...(aliases[step.input]||[])].map(normalize).filter(s=>s.length>=3&&!sensitive.test(s));
 if(!hints.length)return null;
 const scored=[];
 for(const field of fields){
  const human=(field.human||[]).map(normalize),technical=(field.technical||[]).map(normalize),all=[...human,...technical];
  if(!field.css||all.some(s=>sensitive.test(s)||negative[step.input]?.test(s)))continue;
  let score=0;
  for(const hint of hints){
   if(human.includes(hint))score=Math.max(score,120);
   if(technical.includes(hint))score=Math.max(score,100);
   // A complete multiword alias within a longer label, never a lone generic substring.
   if(hint.includes(' ')&&human.some(s=>(' '+s+' ').includes(' '+hint+' ')))score=Math.max(score,80);
  }
  if(score>=80)scored.push({field,score});
 }
 scored.sort((a,b)=>b.score-a.score);
 if(!scored.length||scored.length>1&&scored[0].score-scored[1].score<30)return null;
 return scored[0].field;
}
export async function locateWithFormObserver(page,step){
 if(step?.critical||!['fill','select','upload'].includes(step?.kind)||typeof page?.locator!=='function')return null;
 try{
  const collection=page.locator('input,textarea,select,[contenteditable="true"],[role="combobox"],[aria-haspopup="listbox"]');
  if(typeof collection.evaluateAll!=='function')return null;
  const inspectOptions={kind:step.kind,allowNoCss:true};
  const field=chooseObservedField(await collection.evaluateAll(inspectFields,inspectOptions),step);
  if(!field||field.css==='__identity__')return null;
  const locator=page.locator(field.css);
  if(await locator.count()!==1)return null;
  const current=await locator.evaluateAll(inspectFields,inspectOptions);
  if(current.length!==1||JSON.stringify(current[0])!==JSON.stringify(field))return null;
  return {locator,descriptor:{css:field.css},source:'bounded_form_observer'};
 }catch{return null;}
}

// A reused ID is not identity. Prefer the visible/accessible label over stale technical metadata.
export async function verifyFieldIdentity(locator,step){
 if(!['fill','select','upload'].includes(step?.kind)||!Object.hasOwn(aliases,step?.input))return true;
 try{
  if(typeof locator?.evaluateAll!=='function'||await locator.count()!==1)return false;
  const fields=await locator.evaluateAll(inspectFields,{kind:step.kind,allowNoCss:true});
  if(fields.length!==1)return false;
  const field=fields[0];
  if(!chooseObservedField([field],step))return false;
  if(!field.human?.length)return true;
  const human=field.human.map(label=>label.replace(/\(\s*(?:R\$|BRL|obrigat[oó]rio|opcional)\s*\)/giu,'').trim());
  return Boolean(chooseObservedField([{...field,human,technical:[]}],step));
 }catch{return false;}
}
