import {BUYER_CLASSIFICATION_PROMPT,parseBuyerCategory} from '../ai/buyer-agent-contract.js';
const formatBRL=cents=>'R$ '+(Number(cents||0)/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
export function classifyBuyerQuestion(text){
 const s=String(text??'').toLowerCase();
 if(/\b(?:golpe|link|c[oó]digo|senha|cpf|imei|dep[oó]sito|comprovante|transportadora|entregador|frete|envio)\b/.test(s))return 'unknown';
 if(/troca|pix|dinheiro|cart[ãa]o|parcela|pagamento/.test(s))return 'payment';
 if(/endere[çc]o|local|retir|encontr|entrega/.test(s))return 'meeting';
 if(/nota\s+fiscal|\bnf\b|caixa|carregador|garantia|acess[óo]rio/.test(s))return 'accessories';
 if(/estado|defeito|risco|trinc|funciona|conserva|avaria|arranh/.test(s))return 'condition';
 if(/bateria|armazenamento|mem[óo]ria|\bgb\b|modelo|cor|tela|especifica/.test(s))return 'specifications';
 if(/dispon[ií]vel|ainda\s+tem|ainda\s+est[áa]|vendeu|qual\s+(?:o\s+)?pre[çc]o|quanto\s+custa|^oi\b|^ol[áa]\b/.test(s))return 'availability';
 return null;
}
const privateData=/(?:https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:cpf|imei|senha|rua|avenida|endere[çc]o|chave\s+pix|telefone|whatsapp)\b|\b\d{11,}\b)/i;
const conflictingTerms=/\b(?:aceito\s+trocas?|parcel(?:o|amos)|aceito\s+cart[aã]o|entrega\s+na\s+resid[eê]ncia|retirada\s+em\s+casa)\b/i;
const hasConflict=s=>conflictingTerms.test(String(s).replace(/\bn[ãa]o\s+(?:aceito\s+trocas?|aceito\s+cart[aã]o|parcel(?:o|amos))\b/gi,''));
const safeFact=s=>typeof s==='string'&&!privateData.test(s)&&!hasConflict(s)?s.trim().slice(0,450):'';
export function validateOutboundText(text){const s=String(text??'').trim();if(!s||s.length>2500||/https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:cpf|imei|senha|rua|avenida|chave\s+pix|telefone|whatsapp)\b|\b\d{11,}\b/i.test(s)||hasConflict(s))throw Error('Mensagem contém conteúdo pessoal ou condições fora das regras comerciais.');return s;}
 export function renderBuyerReply(kind,product){
 const title=safeFact(product.title)||'aparelho',price=formatBRL(product.priceCents);
 const description=safeFact(product.description),condition=safeFact(product.condition);
 if(kind==='payment')return 'Aceito somente Pix ou dinheiro na entrega em local público. Não aceito trocas.';
 if(kind==='meeting')return 'Podemos combinar um local público e movimentado para a entrega. Não informo endereço residencial.';
 if(kind==='condition')return condition||description?'Sobre o estado do '+title+': '+[condition,description].filter(Boolean).join(' — ').slice(0,500)+'.':'Não tenho esse detalhe confirmado; vou verificar antes de te responder.';
 if(kind==='specifications'){
  const facts=[safeFact(product.storage)&&'Armazenamento: '+safeFact(product.storage),Number.isInteger(product.batteryHealth)&&product.batteryHealth>=0&&product.batteryHealth<=100?'Saúde da bateria: '+product.batteryHealth+'%':'',description].filter(Boolean);
  return facts.length?'As informações que tenho do '+title+' são: '+facts.join('; ').slice(0,500)+'.':'Não tenho essa especificação confirmada. Vou verificar.';
 }
 if(kind==='accessories')return description?'Esses são os detalhes que tenho registrados: '+description+'. O que não estiver informado, preciso confirmar.':'Preciso confirmar quais acessórios e documentos acompanham o aparelho.';
 if(kind==='availability')return 'Olá! O '+title+' está anunciado por '+price+'. Aceito Pix ou dinheiro na entrega em local público.';
 return 'Posso te ajudar com as informações do '+title+'. Preciso confirmar esse detalhe antes de responder com certeza.';
}

/**
 * Gera resposta conversacional natural em primeira pessoa do vendedor,
 * variando a formulação conforme o histórico recente para evitar respostas repetitivas
 * e aplicando validação estrita de política comercial (`validateOutboundText`).
 */
export function renderNaturalBuyerReply(kind, product, { buyerName = '', previousReplies = [], confirmedFacts = {} } = {}) {
 const title = safeFact(product?.title) || 'aparelho';
 const price = formatBRL(product?.priceCents);
 const cleanFirstName = safeFact(String(buyerName || '').split(/\s+/)[0] || '').replace(/[^\p{L}0-9_-]/gu, '');
 const greeting = cleanFirstName && !/^(comprador|usuário|cliente)$/i.test(cleanFirstName) && (!Array.isArray(previousReplies) || previousReplies.length === 0)
  ? `Oi, ${cleanFirstName}! `
  : '';
 const recent = (Array.isArray(previousReplies) ? previousReplies : []).slice(-3).map(v=>String(v||'').trim()).filter(Boolean);
 const trigrams=s=>{const t=String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();return new Set([...t].map((_,i)=>t.slice(i,i+3)).filter(v=>v.length===3));};
 const similarity=(a,b)=>{const x=trigrams(a),y=trigrams(b);if(!x.size||!y.size)return a===b?1:0;let n=0;for(const t of x)if(y.has(t))n++;return 2*n/(x.size+y.size);};
 const pickVariant=variants=>{
  const ranked=variants.map((text,i)=>({text,i,match:recent.reduce((n,previous)=>Math.max(n,similarity(text,previous)),0)}));
  return (ranked.find(row=>row.match<=0.7)||ranked.sort((a,b)=>a.match-b.match||a.i-b.i)[0]).text;
 };

 const mergedProduct = {
  ...product,
  ...(safeFact(confirmedFacts?.storage) ? { storage: safeFact(confirmedFacts.storage) } : {}),
  ...(Number.isInteger(confirmedFacts?.batteryHealth) ? { batteryHealth: confirmedFacts.batteryHealth } : {}),
  ...(safeFact(confirmedFacts?.condition) ? { condition: safeFact(confirmedFacts.condition) } : {}),
 };

 const base = renderBuyerReply(kind, mergedProduct);
 if (kind === 'availability') {
  const candidate = pickVariant([
   `${greeting}Está disponível sim! O ${title} está por ${price}, pagamento via Pix ou dinheiro na entrega em local público.`,
   `Sim, ainda tenho o ${title}. O anúncio está em ${price} e podemos nos encontrar em local público.`,
   `O valor anunciado do ${title} é ${price}. A entrega é combinada em local público, com Pix ou dinheiro.`,
   `Tenho o ${title} anunciado por ${price}. Posso combinar um encontro em lugar público.`,
   `Por enquanto, o ${title} segue anunciado por ${price}. Pagamento por Pix ou dinheiro na entrega.`,
   base,
  ]);
  return validateOutboundText(candidate);
 }
 if (kind === 'payment') {
  const candidate = pickVariant([
   `${greeting}Faço no Pix ou em dinheiro na hora da entrega em local público. Não aceito trocas.`,
   `No pagamento, prefiro Pix ou dinheiro no encontro público. Trocas não entram na negociação.`,
   `Aceito Pix ou dinheiro pessoalmente, em local público. Não faço troca.`,
   `Podemos acertar por Pix ou dinheiro quando nos encontrarmos em lugar público. Sem trocas.`,
   `Para pagar, pode ser Pix ou dinheiro na entrega em local público. Troca não aceito.`,
   base,
  ]);
  return validateOutboundText(candidate);
 }
 if (kind === 'meeting') {
  const candidate = pickVariant([
   `${greeting}Podemos combinar em um shopping ou local público movimentado que fique bom para nós dois. Não informo endereço residencial.`,
   `Prefiro entregar em local público e movimentado, em horário combinado.`,
   `A entrega pode acontecer em um shopping ou outro ponto público que sirva para nós dois.`,
   `Podemos acertar um encontro em área pública e segura. Não uso endereço de casa.`,
   `O local da entrega a gente combina em um ponto público e movimentado.`,
   base,
  ]);
  return validateOutboundText(candidate);
 }
 return validateOutboundText(pickVariant([
  `${greeting}${base}`.trim(),
  `Sobre isso, ${base}`,
  `Posso te informar o que está confirmado: ${base}`,
  `Pelo que está registrado, ${base}`,
  `No anúncio, a informação que tenho é esta: ${base}`,
 ]));
}

export function missingBuyerFact(text,product){
 const s=String(text??'').toLowerCase();
 if(privateData.test(s)||/\b(?:golpe|link|c[oó]digo|comprovante|dep[oó]sito)\b/i.test(s))return null;
 if(/bateria/.test(s)&&!Number.isInteger(product.batteryHealth))return {key:'battery',label:'a saúde da bateria'};
 if(/armazenamento|mem[óo]ria|quantos\s+gb/.test(s)&&!safeFact(product.storage))return {key:'storage',label:'o armazenamento'};
 if(/nota\s+fiscal|\bnf\b/.test(s)&&!/nota\s+fiscal|\bnf\b/i.test(product.description||''))return {key:'invoice',label:'se acompanha nota fiscal'};
 if(/carregador/.test(s)&&!/carregador/i.test(product.description||''))return {key:'charger',label:'se acompanha carregador'};
 if(/garantia/.test(s)&&!/garantia/i.test(product.description||''))return {key:'warranty',label:'se existe garantia'};
 if(/estado|conserva/.test(s)&&!safeFact(product.condition))return {key:'condition',label:'o estado de conservação'};
 return null;
}
export async function safeBuyerReply({product,buyerText,aiRouter,buyerName='',previousReplies=null,confirmedFacts=null}){
 const missing=missingBuyerFact(buyerText,product);
 if(missing)return 'Vou confirmar '+missing.label+' antes de te responder com certeza.';
 if(!previousReplies&&!buyerName&&/^(?:oi[,! ]+)?(?:ainda\s+(?:est[áa]\s+)?dispon[ií]vel|ainda\s+tem)[?!. ]*$/i.test(String(buyerText).trim()))return 'Está disponível sim! O preço é '+formatBRL(product.priceCents)+'.';
 let kind=classifyBuyerQuestion(buyerText);
 if(!kind&&aiRouter&&!privateData.test(String(buyerText))){
  try{
   const result=await aiRouter.chat([{role:'system',content:BUYER_CLASSIFICATION_PROMPT},{role:'user',content:String(buyerText).slice(0,750)}],{commercialModel:'desapega-triage',totalTimeoutMs:4000,timeoutMs:3500,queueWaitMs:500});
   const value=parseBuyerCategory(typeof result==='string'?result:result?.text);
   if(value)kind=value;
  }catch{}
 }
 if(buyerName||Array.isArray(previousReplies)||(confirmedFacts&&Object.keys(confirmedFacts).length>0)){
  return renderNaturalBuyerReply(kind??'unknown',product,{buyerName,previousReplies:previousReplies||[],confirmedFacts:confirmedFacts||{}});
 }
 return renderBuyerReply(kind??'unknown',product);
}
