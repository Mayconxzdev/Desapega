import {resolveOfferFloor} from '../policy.js';
import {displayedPrices} from '../platforms/listing-evidence.js';
import {validateOutboundText} from './buyer-reply.js';

const MAX_TEXT=400;
const MAX_LINES=4;
const money=(cents)=>'R$ '+(cents/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const normalize=v=>String(v||'').normalize('NFKC').trim().toLocaleLowerCase('pt-BR');
const disallowedPromises=[
 /\b(?:reservo|reservado|seguro\s+(?:pra|para)\s+voc[eê]|guardo\s+pra\s+voc[eê])\b/i,
 /\b(?:frete\s+gr[aá]tis|envio\s+gr[aá]tis|entrego\s+em\s+casa|entrega\s+em\s+(?:sua|tua)\s+casa)\b/i,
 /\b(?:garanto\s+que|dou\s+garantia|ofere[cç]o\s+garantia|garantia\s+de\s+\d+\s+(?:dias|meses|anos))\b/i,
 /\b(?:entrada\s+de\s+\d+|financiamento|parcelamento|sem\s+juros|sinal\s+para\s+reservar)\b/i,
];
function bareMoney(text){
 const out=[];
 const rx=/\b(?:fa[cç]o|consigo|por|pre[cç]o|valor|fecho\s+(?:em|por)|fica\s+(?:em|por))\s*(?:r\$\s*)?(\d{3,5})(?:,(\d{2}))?(?!\s*(?:gb|mb|mah|%))\b/gi;
 for(const match of text.matchAll(rx))out.push(Number(match[1])*100+Number(match[2]||0));
 return out;
}
export function inspectBuyerReply({text,product,listing=null,quoteCents=null,maxDiscountPct=null,buyerText='',requireCurrentModel=false}={}){
 const body=String(text||'').trim();
 if(!body||body.length>MAX_TEXT||body.split(/\r?\n/).length>MAX_LINES)return {ok:false,reason:'length_or_lines'};
 try{validateOutboundText(body);}catch{return {ok:false,reason:'unsafe_content'};}
 if(disallowedPromises.some(rx=>rx.test(body)))return {ok:false,reason:'unsupported_promise'};
 const current=listing?.data?.priceCents??product?.priceCents;
 if(!Number.isSafeInteger(current)||current<=0)return {ok:false,reason:'unknown_price'};
 const floor=resolveOfferFloor(current,product?.minPriceCents??null,null);
 const maxDiscount=Number.isFinite(maxDiscountPct)&&maxDiscountPct>=0&&maxDiscountPct<=100?Math.ceil(current*(1-maxDiscountPct/100)):null;
 if(quoteCents!==null&&( !Number.isSafeInteger(quoteCents)||quoteCents<=0||quoteCents>current||
    floor!==null&&quoteCents<floor||maxDiscount!==null&&quoteCents<maxDiscount))return {ok:false,reason:'invalid_quote'};
 const amounts=[...displayedPrices(body),...bareMoney(body)];
 for(const cents of amounts)if(cents!==current&&cents!==quoteCents)return {ok:false,reason:'price_mismatch'};
 if(requireCurrentModel&&/iphone|galaxy|samsung|motorola|xiaomi|redmi|poco|moto\s+[a-z0-9]/i.test(buyerText)){
  const title=normalize(product?.title);
  if(title&&!normalize(body).includes(title)&&!/\b(?:modelo|aparelho)\s+(?:anunciado|do\s+an[uú]ncio)\b/i.test(body))
   return {ok:false,reason:'model_not_confirmed'};
 }
 return {ok:true,reason:'ok'};
}
export function guardBuyerReply(args){
 const check=inspectBuyerReply(args);
 if(!check.ok){const e=new Error('Resposta não passou na conferência comercial.');e.code='BUYER_REPLY_GUARD_'+check.reason;throw e;}
 return String(args.text).trim();
}
export function safeReplyFallback({product,listing=null,quoteCents=null,maxDiscountPct=null,buyerText=''}={}){
 const price=listing?.data?.priceCents??product?.priceCents;
 const generic='Vou confirmar esse detalhe antes de te responder com certeza.';
 const title=String(product?.title||'').trim();
 const titleSafe=title&&title.length<=90&&!/https?:|@|\b(?:cpf|imei|senha|rua|avenida|telefone|whatsapp)\b/i.test(title)?title:'aparelho anunciado';
 const specific=Number.isSafeInteger(price)&&price>0?
  'Vou confirmar essa informação antes de fechar. O '+titleSafe+' está anunciado por '+money(price)+'. Podemos combinar em local público.':generic;
 const text=inspectBuyerReply({text:specific,product,listing,quoteCents,maxDiscountPct,buyerText}).ok?specific:generic;
 return guardBuyerReply({text,product,listing,quoteCents,maxDiscountPct,buyerText});
}
export function guardedGeneratedReply(args){
 const first=inspectBuyerReply(args);
 if(first.ok)return {text:String(args.text).trim(),fallback:false};
 // Generator output is untrusted: one deterministic alternative, then a
 // narrow template. No extra cloud call or hidden seller data transmission.
 const alternative=safeReplyFallback(args);
 return {text:alternative,fallback:true,reason:first.reason};
}

export function sellerAuthorizedQuote({text,product,listing=null}={}){
 const body=String(text||'').trim();
 if(!/\b(?:consigo\s+(?:fechar|fazer)|fecho|fa[cç]o|aceito)\s+(?:por|em)\s*r\$\s*\d/i.test(body))return null;
 const values=[...new Set(displayedPrices(body))];
 if(values.length!==1)return null;
 const value=values[0],current=listing?.data?.priceCents??product?.priceCents;
 if(value===current||!Number.isSafeInteger(current)||value>current)return null;
 const floor=resolveOfferFloor(current,product?.minPriceCents??null,null);
 if(floor!==null&&value===floor)return null;
 return inspectBuyerReply({text:body,product,listing,quoteCents:value}).ok?value:null;
}
