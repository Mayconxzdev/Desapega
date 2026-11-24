import {createHash} from 'node:crypto';
const hash=value=>createHash('sha256').update(String(value)).digest('hex');
const draftKey=sender=>'sales.intake.'+hash(sender);
const receiptKey=(sender,id)=>'sales.receipt.'+hash(JSON.stringify([sender,id]));
export function withSellerReceipt(store,sender,ids,fn){
 const keys=[...new Set((Array.isArray(ids)?ids:[]).filter(id=>typeof id==='string'&&id.length>0&&id.length<=200))].map(id=>receiptKey(sender,id));
 return store.transaction(()=>{
  const known=keys.filter(key=>store.getSetting(key,false));
  if(known.length)return {ok:true,action:known.length===keys.length?'duplicate_command':'partial_duplicate_command',duplicate:true,reply:known.length===keys.length?null:'Recebi mensagens repetidas junto com novas. Envie novamente só o novo pedido.'};
  const result=fn();
  if(result?.then)throw Error('Operação de entrada deve ser síncrona.');
  for(const key of keys)store.setSetting(key,{action:result.action,at:Date.now()});
  return result;
 });
}
export function readIntake(store,sender,ttl=10*60_000){
 const value=store.getSetting(draftKey(sender),null);
 return value&&Number.isFinite(value.updatedAt)&&Date.now()-value.updatedAt<=ttl?value:null;
}
export function clearIntake(store,sender){store.deleteSetting(draftKey(sender));}
export function writeIntake(store,sender,draft){store.setSetting(draftKey(sender),{...draft,updatedAt:Date.now()});}
const currency=/\b(?:por|pre[çc]o|valor)\s*(?:de\s+|[:=]\s*)?(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)\b|R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)\b/gi;
export function sellerPrice(text,{allowBare=false}={}){
 const source=String(text||'');
 const tokens=[...source.matchAll(currency)].filter(m=>!/^\s*(?:%|gb\b|tb\b|mb\b|mah\b|hz\b|mp\b)/i.test(source.slice(m.index+m[0].length))).map(m=>m[1]||m[2]);
 const tail=source.match(/(?:^|[,;\n]\s*)(\d{3,7}(?:,\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)(?:\s*reais)?\s*[.!]?$/i);
 if(!tokens.length&&tail)tokens.push(tail[1]);
 if(!tokens.length&&allowBare&&/^\s*\d{2,7}(?:[,.]\d{1,2})?\s*$|^\s*\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?\s*$/.test(source))tokens.push(source.trim());
 const prices=[...new Set(tokens.map(raw=>{
  const value=raw.includes(',')?Number(raw.replace(/\./g,'').replace(',','.')):/^\d{1,3}(?:\.\d{3})+$/.test(raw)?Number(raw.replace(/\./g,'')):Number(raw);
  return Math.round(value*100);
 }).filter(n=>Number.isSafeInteger(n)&&n>0))];
 return prices.length===1?prices[0]:null;
}
const privacy=/(?:\b(?:cpf|rg|imei|senha|password|pin|chave\s+pix|endere[çc]o|rua|avenida|resid[eê]ncia|telefone|whatsapp|e-?mail)\b|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{11,}\b)/i;
export function safeSellerDescription(text){
 const src=String(text||'').replace(/^(?:desapega[\s,:;-]+)?(?:publica|anuncia|cadastra|vende|bota\s+pra\s+vender)\s*(?:esse|essa|este|esta)?\s*/i,'').replace(currency,' ').trim();
 return src.split(/[\n;]+/).map(s=>s.trim()).filter(s=>s&&!privacy.test(s)&&! /^\d[\d.,\s]*$/.test(s)).join('\n').slice(0,3500);
}
export function mergeIntake(previous,{text,fields,photos=[],allowBare=false}){
 const prior=previous||{};
 const price=sellerPrice(text,{allowBare});
 const explicitPrice=[...String(text||'').matchAll(currency)].length>0;
 const conflict=Boolean(prior.fields?.model&&fields.model&&prior.fields.model.toLowerCase()!==fields.model.toLowerCase());
 if(conflict)return {conflict:true};
 const merged={...prior.fields};
 for(const key of ['title','model','brand','storage','batteryHealth','condition'])if(fields[key])merged[key]=fields[key];
 if(explicitPrice||price!==null)merged.priceCents=price;
 if(!merged.title&&merged.model)merged.title=merged.model;
 const descriptions=[...new Set([...(prior.descriptions||[]),safeSellerDescription(text)].filter(Boolean))];
 return {fields:merged,descriptions,photos:[...new Set([...(prior.photos||[]),...photos])].slice(0,20)};
}
