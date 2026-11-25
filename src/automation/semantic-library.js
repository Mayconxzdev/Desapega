import fs from 'node:fs';
import {createRequire} from 'node:module';
import {isAllowedUrl} from '../platforms/registry.js';
const require=createRequire(import.meta.url);
let bundle;
function source(){
 return bundle??=fs.readFileSync(require.resolve('@testing-library/dom/dist/@testing-library/dom.umd.js'),'utf8');
}
function findField({hints,kind},q){
 // Avoid a large role/label scan on pathological pages. The bounded form
 // observer remains available; no page data is sent outside Chromium.
 if(!document.body||document.querySelectorAll('*').length>15000||document.querySelectorAll('input,textarea,select,[contenteditable="true"]').length>300)return null;
 const matched=new Set();
 for(const name of hints){
  for(const fn of [q.queryAllByLabelText,q.queryAllByPlaceholderText]){
   for(const el of fn(document.body,name,{exact:false})) matched.add(el);
  }
  for(const role of (kind==='select'?['combobox']:['textbox','spinbutton'])){
   for(const el of q.queryAllByRole(document.body,role,{name,exact:false}))matched.add(el);
  }
 }
 const eligible=[...matched].filter(el=>{
  if(el.disabled||el.readOnly||el.closest('[hidden],[aria-hidden="true"]')||/password|hidden|email|tel/i.test(el.type||''))return false;
  if(kind==='upload')return el.tagName==='INPUT'&&el.type==='file';
  if(kind==='select')return el.tagName==='SELECT';
  return el.tagName==='TEXTAREA'||(el.tagName==='INPUT'&&['text','number','search',''].includes(el.type))||el.isContentEditable;
 });
 if(eligible.length!==1)return null;
 const el=eligible[0];let selector=null;
 if(el.id)selector='#'+CSS.escape(el.id);
 else if(el.name)selector=el.tagName.toLowerCase()+'[name='+JSON.stringify(el.name)+']';
 else for(const attr of ['aria-label','placeholder']){const value=el.getAttribute(attr);if(value&&/^[-_\p{L} ]{1,100}$/u.test(value)){selector=el.tagName.toLowerCase()+'['+attr+'='+JSON.stringify(value)+']';break;}}
 return selector&&document.querySelectorAll(selector).length===1?selector:null;
}
// Independent WAI-ARIA implementation; read-only, no clicks or security bypass.
export async function locateWithTestingLibrary(page,step,platform,{signal}={}){
 if(signal?.aborted||!['fill','select','upload'].includes(step?.kind)||step.critical||!isAllowedUrl(platform,page.url())) return null;
 const labels={title:['Título','Title','Nome do produto'],price:['Preço','Price','Valor'],description:['Descrição','Description','Detalhes'],condition:['Condição','Condition','Estado'],location:['Localização','Location','Cidade','Bairro'],photos:['Fotos','Photos','Imagens','Adicionar fotos'],category:['Categoria','Category','Categoria do produto'],brand:['Marca','Brand','Marca do aparelho']};
 const hints=[...new Set([step.selector?.label,step.selector?.placeholder,...(labels[step.input]||[])].filter(x=>typeof x==='string'&&x.length>1&&x.length<100&&!/senha|password|cartão|cpf|token|pix|payment/i.test(x)))];
 if(!hints.length)return null;
 try{
  const args=JSON.stringify({hints,kind:step.kind});
  const css=await page.evaluate('(()=>{const module={exports:{}};const exports=module.exports;'+source()+'\n;return ('+findField.toString()+')('+args+',module.exports);})()');
  if(!css||signal?.aborted)return null;
  const locator=page.locator(css);
  return await locator.count()===1&&!signal?.aborted?{locator,descriptor:{css},source:'testing_library_dom'}:null;
 }catch{return null;}
}
