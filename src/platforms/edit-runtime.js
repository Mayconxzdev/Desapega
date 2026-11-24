import {getPlatform,isAllowedUrl} from './registry.js';
import {listingIdentity} from './listing-evidence.js';
import {detectSecurityChallenge} from '../automation/router.js';
const cardSelector='[data-ad-id],[data-listing-id],[data-testid="listing-item"],[data-testid="marketplace-listing-item"],.olx-ad-card';
const block=reason=>({status:'assisted_required',verified:false,reason});
const uncertain=reason=>({status:'awaiting_verification',verified:false,reason});
const norm=v=>String(v??'').normalize('NFKC').replace(/\r\n/g,'\n').trim();
export function safeEditUrl(platform,raw,listingUrl){
 const listing=listingIdentity(platform,listingUrl);if(!listing||!raw)return null;
 try{
  const u=new URL(raw,getPlatform(platform).homepage);
  if(!isAllowedUrl(platform,u.href)||u.hash||u.username||u.password||u.port)return null;
  const path=u.pathname.replace(/\/$/,'');
  if(platform==='facebook'&&u.hostname!=='www.facebook.com')return null;
  if(platform==='olx'&&!['www.olx.com.br','olx.com.br','anunciar.olx.com.br'].includes(u.hostname))return null;
  const matches=platform==='facebook'?/^\/marketplace\/(?:edit|editar)(?:\/(\d+))?$/.exec(path):/^\/(?:perfil\/meus-anuncios\/|anunciar\/)?(?:editar|edit)(?:\/(\d+))?$/.exec(path);
  if(!matches)return null;
  const params=[...u.searchParams.entries()];
  if(params.some(([k])=>!['listing_id','ad_id','id'].includes(k))||params.length>1)return null;
  const ids=[matches[1],...params.map(([,v])=>v)].filter(Boolean);
  return ids.length&&ids.every(id=>id===listing.id)?u.href:null;
 }catch{return null;}
}
export function editPatch(patch){
 if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!['title','description','priceCents'].includes(k)))throw Error('Campos de edição inválidos.');
 const out={};
 for(const [name,max,min] of [['title',90,5],['description',6000,1]])if(Object.hasOwn(patch,name)){
  const value=norm(patch[name]);if(typeof patch[name]!=='string'||value.length<min||value.length>max)throw Error('Texto de edição inválido.');
  if(/https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:cpf|imei|senha|endere[çc]o\s+residencial|rua|avenida|chave\s+pix)\b|\b\d{11,}\b/i.test(value))throw Error('Dados pessoais não permitidos no anúncio.');
  out[name]=value;
 }
 if(Object.hasOwn(patch,'priceCents')){if(!Number.isSafeInteger(patch.priceCents)||patch.priceCents<=0||patch.priceCents>100000000)throw Error('Preço inválido.');out.priceCents=patch.priceCents;}
 if(!Object.keys(out).length)throw Error('Nenhuma alteração informada.');
 return out;
}
const fieldSelectors={title:['Título','Title','Nome do produto'],description:['Descrição','Description','Descrição do produto'],priceCents:['Preço','Price','Preço de venda']};
async function getField(page,key){
 const hits=[];
 for(const label of fieldSelectors[key]){
  const loc=page.getByLabel(label,{exact:true});
  if(await loc.count()===1&&await loc.isVisible()&&await loc.isEditable()){
   const valid=await loc.evaluate(el=>['INPUT','TEXTAREA'].includes(el.tagName)&&!['password','hidden','file','email','tel'].includes(el.type));
   if(valid)hits.push(loc);
  }
 }
 return hits.length===1?hits[0]:null;
}
function centsOf(value){
 const s=String(value??'').trim().replace(/^R\$\s*/,'');
 if(!/^(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[,.]\d{1,2})?)$/.test(s))return null;
 return Math.round((s.includes(',')?Number(s.replace(/\./g,'').replace(',','.')):/^\d{1,3}(?:\.\d{3})+$/.test(s)?Number(s.replace(/\./g,'')):Number(s))*100);
}
async function readFields(page,patch){
 const fields={};
 for(const key of Object.keys(patch)){const loc=await getField(page,key);if(!loc)return null;fields[key]=loc;}
 return fields;
}
async function matching(fields,patch){
 for(const [key,value] of Object.entries(patch)){const actual=await fields[key].inputValue();if(key==='priceCents'?centsOf(actual)!==value:norm(actual)!==value)return false;}
 return true;
}
async function locateEditor(page,platform,listingUrl){
 const home=new URL(getPlatform(platform).sellingUrl),actual=new URL(page.url());
 if(actual.origin!==home.origin||actual.pathname.replace(/\/$/,'')!==home.pathname.replace(/\/$/,'')||(await detectSecurityChallenge(page)).detected)return null;
 const target=listingIdentity(platform,listingUrl);if(!target)return null;
 const cards=await page.locator(cardSelector).evaluateAll(els=>els.map(e=>[...e.querySelectorAll('a[href]')].map(a=>({url:a.href,label:(a.getAttribute('aria-label')||a.innerText||'').trim()}))));
 const matchingCards=cards.filter(links=>links.some(l=>listingIdentity(platform,l.url)?.url===target.url));
 if(matchingCards.length!==1)return null;
 const urls=[...new Set(matchingCards[0].filter(l=>/^(editar(?: anúncio)?|edit(?: listing)?)$/i.test(l.label)).map(l=>safeEditUrl(platform,l.url,listingUrl)).filter(Boolean))];
 return urls.length===1?urls[0]:null;
}
async function openEditor(page,platform,listingUrl){
 const url=await locateEditor(page,platform,listingUrl);if(!url)return null;
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
 return safeEditUrl(platform,page.url(),listingUrl)===url&&!(await detectSecurityChallenge(page)).detected?url:null;
}
export async function inspectVerifiedEdit({page,platform,listingUrl,patch}){
 patch=editPatch(patch);
 if(!await openEditor(page,platform,listingUrl))return {verified:false};
 const fields=await readFields(page,patch);return {verified:Boolean(fields&&await matching(fields,patch))};
}
export async function updateVerifiedEdit({page,platform,listingUrl,listingId,patch,beforeCommit}){
 patch=editPatch(patch);
 if(typeof beforeCommit!=='function')return block('Confirmação de edição indisponível.');
 const editor=await openEditor(page,platform,listingUrl);
 if(!editor)return block('Editor não vinculado ao anúncio de forma inequívoca.');
 const fields=await readFields(page,patch);
 if(!fields)return block('Campos de edição não confirmados.');
 if(await matching(fields,patch))return {status:'listing_edited',verified:true,listingId,deduplicated:true};
 const buttons=[];
 for(const name of ['Salvar alterações','Salvar','Save changes','Save']){
  const loc=page.getByRole('button',{name,exact:true});
  if(await loc.count()===1&&await loc.isVisible()&&await loc.isEnabled())buttons.push(loc);
 }
 if(buttons.length!==1)return block('Botão de salvar ambíguo.');
 for(const [key,value] of Object.entries(patch)){
  const loc=fields[key];
  if(key==='priceCents'){
   const type=await loc.getAttribute('type');
   await loc.fill((value/100).toFixed(2).replace('.',type==='number'?'.':','),{timeout:10000});
  }else await loc.fill(value,{timeout:10000});
 }
 if(safeEditUrl(platform,page.url(),listingUrl)!==editor||(await detectSecurityChallenge(page)).detected||!await matching(fields,patch))return block('Campos ou página mudaram durante a edição.');
 await beforeCommit();
 if(safeEditUrl(platform,page.url(),listingUrl)!==editor||(await detectSecurityChallenge(page)).detected||!await matching(fields,patch))return block('Editor mudou antes de salvar.');
 await buttons[0].click({timeout:10000});
 // Read independently from the authenticated seller area, never infer success from a toast.
 await page.goto(getPlatform(platform).sellingUrl,{waitUntil:'domcontentloaded',timeout:30000});
 const result=await inspectVerifiedEdit({page,platform,listingUrl,patch});
 return result.verified?{status:'listing_edited',verified:true,listingId}:uncertain('Alteração submetida, mas os valores persistidos não foram confirmados.');
}
