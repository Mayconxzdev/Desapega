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
  if(kind==='select')return tag==='select'&&el.getClientRects().length>0;
  if(kind==='upload')return tag==='input'&&type==='file';
  if(kind!=='click'||!el.getClientRects().length)return false;
  if(critical)return tag==='button'||el.getAttribute('role')==='button'||type==='submit';
  // Unreviewed final/paid/destructive actions are forbidden even when a recorder misclassified them.
  if(type==='submit'||/publicar|anunciar|confirmar|finalizar|enviar|publish|post listing|submit|comprar|pagar|checkout|payment|delete|excluir|remover|impulsion|turbinar|destacar|boost/i.test(label))return false;
  return ['button','a'].includes(tag)||['button','option','menuitem','tab','radio','checkbox'].includes(el.getAttribute('role'))||tag==='input'&&['button','checkbox','radio'].includes(type);
 },{kind:step.kind,critical:Boolean(step.critical)})===true;}catch{return false;}
}
// Resolve a seller-supplied native option without fuzzy matching or guessing.
export async function resolveExplicitOptionLabel(locator,value){
 if(typeof value!=='string'||!value.trim()||value.length>120||await locator.count()!==1)return null;
 try{return await locator.evaluate((el,value)=>{const norm=s=>String(s).normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');const matches=Array.from(el.options||[]).filter(o=>norm(o.label)===norm(value));return el.tagName==='SELECT'&&!el.multiple&&matches.length===1&&Boolean(matches[0].value)&&!matches[0].disabled&&!matches[0].hidden&&!matches[0].closest('optgroup[disabled]')?matches[0].label:null;},value);}catch{return null;}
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
   const matched=Array.from(el.options||[]).filter(o=>norm(o.label)===norm(value));
   return el.tagName==='SELECT'&&!el.multiple&&matched.length===1&&Boolean(matched[0].value)&&matched[0].selected&&!matched[0].disabled&&!matched[0].hidden&&!matched[0].closest('optgroup[disabled]');
  }
  if(kind==='upload'){
   const expected=value.map(file=>String(file).split(/[\\/]/).pop()).sort();const actual=Array.from(el.files||[],f=>f.name).sort();
   return expected.length===actual.length&&expected.every((name,i)=>name===actual[i]);
  }
  return false;
 },{kind:step.kind,input:step.input,value})===true;}catch{return false;}
}
