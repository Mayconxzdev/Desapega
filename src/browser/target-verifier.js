import { verifyFieldIdentity } from '../automation/form-observer.js';
// Production replay must independently verify the type and sensitivity of a target before mutation.
export async function verifyReplayTarget(locator,step){
 if(typeof locator?.evaluate!=='function'||await locator.count()!==1||!await verifyFieldIdentity(locator,step))return false;
 try{return await locator.evaluate((el,{kind,critical})=>{
  const tag=el.tagName.toLowerCase(),type=String(el.type||'').toLowerCase();
  const label=(el.getAttribute('aria-label')||el.innerText||el.value||'').trim();
  const meta=[el.id,el.name,el.getAttribute('aria-label'),el.getAttribute('placeholder'),el.getAttribute('autocomplete'),...Array.from(el.labels||[],l=>l.textContent)].join(' ');
  if(el.disabled||el.readOnly||el.getAttribute('aria-disabled')==='true'||el.getAttribute('aria-readonly')==='true'||el.closest('[inert],[aria-hidden="true"]'))return false;
  if(/senha|password|token|one-time-code|\bcpf\b|\bcvv\b|cart[aã]o|credit.card|\bcc-|\bpix\b|payment|pagamento|e.?mail|telefone|phone|street-address|postal-code|endere[cç]o residencial/i.test(meta))return false;
  if(kind==='fill')return el.getClientRects().length>0&&(tag==='textarea'||tag==='input'&&['text','number','search',''].includes(type)||el.isContentEditable);
  if(kind==='select')return (tag==='select'||el.getAttribute('role')==='combobox'||el.getAttribute('aria-haspopup')==='listbox')&&el.getClientRects().length>0;
  if(kind==='upload')return tag==='input'&&type==='file';
  if(kind!=='click'||!el.getClientRects().length)return false;
  if(critical)return tag==='button'||el.getAttribute('role')==='button'||type==='submit';
  // Unreviewed final/paid/destructive actions are forbidden even when a recorder misclassified them.
  if(type==='submit'||/publicar|anunciar|confirmar|finalizar|enviar|publish|post listing|submit|comprar|pagar|checkout|payment|delete|excluir|remover|impulsion|turbinar|destacar|boost/i.test(label))return false;
  return ['button','a'].includes(tag)||['button','option','menuitem','tab','radio','checkbox'].includes(el.getAttribute('role'))||tag==='input'&&['button','checkbox','radio'].includes(type);
 },{kind:step.kind,critical:Boolean(step.critical)})===true;}catch{return false;}
}
// Resolve a seller-supplied native select or ARIA combobox option without fuzzy matching or guessing.
export async function resolveExplicitOptionLabel(locator,value){
 if(typeof value!=='string'||!value.trim()||value.length>120||await locator.count()!==1)return null;
 try{return await locator.evaluate((el,value)=>{
  const norm=s=>String(s||'').normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');
  if(el.tagName==='SELECT'){
   const matches=Array.from(el.options||[]).filter(o=>norm(o.label)===norm(value));
   return !el.multiple&&matches.length===1&&Boolean(matches[0].value)&&!matches[0].disabled&&!matches[0].hidden&&!matches[0].closest('optgroup[disabled]')?matches[0].label:null;
  }
  const isAria=el.getAttribute('role')==='combobox'||el.getAttribute('aria-haspopup')==='listbox'||el.getAttribute('aria-haspopup')==='menu';
  if(!isAria)return null;
  const listboxId=el.getAttribute('aria-controls')||el.getAttribute('aria-owns');
  const root=el.getRootNode?.()||document;
  const listbox=listboxId?root.getElementById?.(listboxId):null;
  if(!listbox)return null;
  const options=Array.from(listbox.querySelectorAll('[role="option"],[role="menuitem"],[role="menuitemradio"]')).filter(o=>o.getAttribute('aria-disabled')!=='true'&&!o.hasAttribute('disabled'));
  const matches=options.filter(o=>norm(o.textContent)===norm(value));
  return matches.length===1?matches[0].textContent.replace(/\s+/g,' ').trim():null;
 },value);}catch{return null;}
}
export async function applyExplicitSelect(page,locator,label){
 const isNative=await locator.evaluate(el=>el.tagName==='SELECT');
 if(isNative){await locator.selectOption({label},{timeout:10000});return;}
 const listboxId=await locator.evaluate(el=>el.getAttribute('aria-controls')||el.getAttribute('aria-owns')||'');
 await locator.click({timeout:5000});
 const scope=listboxId?page.locator('#'+listboxId):page.locator('[role="listbox"],[role="menu"]');
 const option=scope.getByRole('option',{name:label,exact:true});
 if(await option.count()===1){await option.click({timeout:5000});return;}
 const menuItem=scope.getByRole('menuitem',{name:label,exact:true});
 if(await menuItem.count()===1){await menuItem.click({timeout:5000});return;}
 const menuRadio=scope.getByRole('menuitemradio',{name:label,exact:true});
 if(await menuRadio.count()===1){await menuRadio.click({timeout:5000});return;}
 throw new Error('Opção ARIA combobox/menu inexistente ou ambígua.');
}
export async function verifyReplayResult(locator,step,value){
 if(typeof locator?.evaluate!=='function'||await locator.count()!==1)return false;
 try{return await locator.evaluate((el,{kind,input,value})=>{
  const clean=x=>String(x??'').replace(/\s+/g,' ').trim();
  if(kind==='fill'){
   const actual=el.isContentEditable?el.innerText:el.value;
   if(input==='price'){
    const parse=x=>{let s=String(x).trim().replace(/^R\$\s*/,'').replace(/\s/g,'');if(/^\d+(?:\.\d+)?$/.test(s))return Number(s);if(/^\d{1,3}(?:\.\d{3})*,\d{2}$/.test(s)||/^\d+,\d{2}$/.test(s))return Number(s.replace(/\./g,'').replace(',','.'));return NaN;};
    return Number.isFinite(parse(actual))&&Math.round(parse(actual)*100)===Math.round(Number(value)*100);
   }
   return clean(actual)===clean(value);
  }
  if(kind==='select'){
   const norm=s=>clean(s).normalize('NFC').toLocaleLowerCase('pt-BR');
   if(el.tagName==='SELECT'){
    const matched=Array.from(el.options||[]).filter(o=>norm(o.label)===norm(value));
    return !el.multiple&&matched.length===1&&Boolean(matched[0].value)&&matched[0].selected&&!matched[0].disabled&&!matched[0].hidden&&!matched[0].closest('optgroup[disabled]');
   }
   const isAria=el.getAttribute('role')==='combobox'||el.getAttribute('aria-haspopup')==='listbox';
   if(!isAria)return false;
   const displayed=el.value||el.getAttribute('data-selected-label')||el.innerText||'';
   if(norm(displayed)!==norm(value))return false;
   const listboxId=el.getAttribute('aria-controls')||el.getAttribute('aria-owns');
   const root=el.getRootNode?.()||document;
   const listbox=listboxId?root.getElementById?.(listboxId):null;
   if(listbox){
    const selected=Array.from(listbox.querySelectorAll('[role="option"][aria-selected="true"]'));
    if(selected.length===1&&norm(selected[0].textContent)!==norm(value))return false;
   }
   return true;
  }
  if(kind==='upload'){
   const expected=value.map(file=>String(file).split(/[\\/]/).pop()).sort();const actual=Array.from(el.files||[],f=>f.name).sort();
   return expected.length===actual.length&&expected.every((name,i)=>name===actual[i]);
  }
  return false;
 },{kind:step.kind,input:step.input,value})===true;}catch{return false;}
}
