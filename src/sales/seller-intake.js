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
const currency=/\b(?:por|pre[çc]o|valor|quero|pe[çc]o)\s*(?:de\s+|[:=]\s*)?(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)\b|R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)\b/gi;
const descriptionPrice=new RegExp(`(?:${currency.source})(?:[ \t]+(?:nele|nela)\\b)?`,'gi');
const privateLimitMarker=/\b(?:pre[çc]o\s+m[ií]nimo|m[ií]nimo|n[ãa]o\s+abaixo\s+de|aceito\s+a\s+partir\s+de|((?:n[ãa]o\s+)?pode\s+negociar\s+at[eé]))(?=$|[\s:=,;.!?])/gi;
const privateLimitClause=new RegExp(privateLimitMarker.source+String.raw`\s*(?:[:=]\s*|de\s+)?(?:R\$\s*)?(?:(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:,\d{1,2})?)(?=$|[^\d.,]|[.,](?![\d.,])))?`,'gi');
export function sellerPrice(text,{allowBare=false}={}){
 const source=splitPrivateLimit(text).publicText;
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
export function splitPrivateLimit(text){
 const source=String(text||'');
 const matches=[...source.matchAll(privateLimitMarker)];
 if(!matches.length)return {publicText:source,limitCents:null,invalid:false};
 const values=[];let invalid=false;
 const publicText=source.replace(privateLimitClause,(_,negotiation,raw)=>{
 if(!raw||/^n[ãa]o\s/i.test(negotiation||'')){invalid=true;return '';}
 const n=Math.round(Number(raw.replace(/\./g,'').replace(',','.'))*100);if(!Number.isSafeInteger(n)||n<=0)invalid=true;else values.push(n);return '';
 });
 if(values.length!==1||matches.length!==1||/\b(?:ou|entre)\b/i.test(source.slice(matches[0].index)))invalid=true;
 return {publicText,limitCents:invalid?null:values[0],invalid};
}
const privacy=/(?:\b(?:cpf|rg|imei|senha|password|pin|chave\s+pix|endere[çc]o|rua|avenida|resid[eê]ncia|telefone|whatsapp|e-?mail)\b|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{11,}\b)/i;
export function safeSellerDescription(text){
 const src=splitPrivateLimit(text).publicText
  .replace(/^(?:desapega[\s,:;-]+)?(?:publica|anuncia|cadastra|vende|bota\s+pra\s+vender)\s*(?:esse|essa|este|esta)?\s*/i,'')
  .replace(descriptionPrice,' ')
  .replace(/[ \t]+([,.;!?])/g,'$1')
  .replace(/([.!?])[,.;]+/g,'$1')
  .trim();
 return src.split(/[\n;]+/).map(s=>s.trim()).filter(s=>s&&!privacy.test(s)&&! /^\d[\d.,\s]*$/.test(s)).join('\n').slice(0,3500);
}
export function mergeIntake(previous,{text,fields,photos=[],allowBare=false}){
 const prior=previous||{};
 const limit=splitPrivateLimit(text);
 const price=sellerPrice(text,{allowBare});
 const explicitPrice=[...limit.publicText.matchAll(currency)].length>0;
 const conflict=Boolean(prior.fields?.model&&fields.model&&prior.fields.model.toLowerCase()!==fields.model.toLowerCase());
 if(conflict)return {conflict:true};
 const merged={...prior.fields};
 for(const key of ['title','model','brand','storage','batteryHealth','condition','category'])if(fields[key])merged[key]=fields[key];
 if(explicitPrice||price!==null)merged.priceCents=price;
 if(limit.invalid)return {invalidLimit:true};
 if(limit.limitCents!==null)merged.minPriceCents=limit.limitCents;
 if(merged.minPriceCents&&merged.priceCents&&merged.minPriceCents>merged.priceCents)return {invalidLimit:true};
 if(!merged.title&&merged.model)merged.title=merged.model;
 const descriptions=[...new Set([...(prior.descriptions||[]),safeSellerDescription(text)].filter(Boolean))];
 return {fields:merged,descriptions,photos:[...new Set([...(prior.photos||[]),...photos])].slice(0,20)};
}

export function buyerOfferCents(text){
 const s=String(text||'').trim();
 if(!s||/\b(?:quanto custa|qual (?:é )?o preço|qual valor|preço anunciado|quanto está|bateria|armazenamento|quantos gb|troca)\b/i.test(s))return null;
 const verb=/\b(?:aceit(?:a|aria|ar)|ofere[çc]o|oferta|fa[çc]o|faz|pago|pagaria|fecho|fecha|fecharia|dou|consigo|leva|levo|proposta)\s*(?:por|de|até)?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)(?=$|[^\d.,]|[.,](?!\d))/gi;
 const offers=[...s.matchAll(verb)].filter(m=>!/^\s*(?:%|gb\b|tb\b|mb\b|mah\b|hz\b|mp\b|vezes\b|x\b)/i.test(s.slice(m.index+m[0].length))).map(m=>sellerPrice('R$ '+m[1]));
 const wanted=s.match(/^quero\s+(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)(?=$|[^\d.,]|[.,](?!\d))(?=\s*(?:$|[,;.!?]|(?:no pix|em dinheiro|à vista|reais)\b))/i);
 if(wanted)offers.push(sellerPrice('R$ '+wanted[1]));
 const explicit=[...s.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)(?=$|[^\d.,]|[.,](?!\d))/gi)].map(m=>sellerPrice('R$ '+m[1]));
 const bare=s.match(/^\s*(\d{3,7}(?:,\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)\s*(?:no pix|em dinheiro|à vista|reais)?[?!.]?\s*$/i);
 const values=[...new Set([...offers,...explicit,...(bare?[sellerPrice('R$ '+bare[1])]:[])].filter(n=>Number.isSafeInteger(n)&&n>0))];
 if(values.length!==1||/\b(?:ou|entre)\b/i.test(s))return null;
 if(!offers.length&&!bare&&!/^\s*R\$\s*[\d.,]+\s*[?!.]?\s*$/.test(s)&&!/\b(?:aceita|ofere[çc]o|fa[çc]o|faz|pago|fecho|fecha|fecharia|dou|proposta|leva|levo)\b/i.test(s))return null;
 return values[0];
}
export function sellerDecisionAmount(text){
 const s=String(text||'').replace(/#[a-f0-9-]{8,36}\b/gi,'');
 const candidate=s.match(/^(?:não\s+aceit[ao]r?|não\s+aprova|não\s+fecha|pode\s+(?:aceitar|fechar|recusar)|aceito|aceitar|aprova|aprovado|rejeita|rejeitado|recusa|recusar)\s+(?:por\s+)?(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)(?=$|[^\d.,]|[.,](?!\d))/i);
 const explicit=[...s.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{2,7}(?:[,.]\d{1,2})?)(?=$|[^\d.,]|[.,](?!\d))/gi)].map(m=>sellerPrice('R$ '+m[1]));
 if(candidate&&!/^\s*(?:gb|tb|%)/i.test(s.slice(candidate[0].length)))explicit.push(sellerPrice('R$ '+candidate[1]));
 const values=[...new Set(explicit.filter(n=>Number.isSafeInteger(n)&&n>0))];
 return {amountCents:values.length===1?values[0]:null,amountAmbiguous:values.length>1||Boolean(values.length&&/\b(?:ou|entre)\b/i.test(s))};
}
