import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

const FIELDS=Object.freeze({title:'lab-title',price:'lab-price',description:'lab-description'});
function labUrl(port){if(!Number.isInteger(port)||port<1||port>65535)throw Error('Porta inválida.');return 'http://127.0.0.1:'+port+'/lab';}
export function prepareBrowserLearnRecording(skill,port=4177){
 const url=labUrl(port);
 if(skill?.platform!=='lab'||!['reviewed','draft','recorded'].includes(skill.status)||!Array.isArray(skill.steps)||!skill.steps.length||skill.steps.length>30)throw Error('Somente gravações do laboratório.');
 const raw=[],seen=new Set();const now=Date.now();
 for(const step of skill.steps){
  if(step.kind!=='fill'||step.critical||step.url!==url||!Object.hasOwn(FIELDS,step.input)||step.selector?.css!=='#'+FIELDS[step.input]||seen.has(step.input))throw Error('Passo incompatível com compilação de laboratório.');
  seen.add(step.input);raw.push({seq:raw.length+1,action:'type',selectors:{css:'#'+FIELDS[step.input]},axSnippet:'',url,framePath:[],ts:now});
 }
 return {recording:{id:randomUUID(),name:'Desapega-Lab-BrowserLearn',startUrl:url,startedAt:now,endedAt:now,status:'complete'},raw,now};
}
export function importBrowserLearnWorkflow(workflow,port=4177){
 const url=labUrl(port);if(!Array.isArray(workflow?.steps)||workflow.steps.length<2||workflow.steps.length>4||!Array.isArray(workflow.params)||workflow.params.length!==workflow.steps.length-1)throw Error('Workflow inválido.');
 const first=workflow.steps[0];if(first.action!=='navigate'||first.url!==url||!Array.isArray(first.framePath)||first.framePath.length||first.expected?.urlPath!==undefined&&first.expected.urlPath!==url)throw Error('Destino BrowserLearn inválido.');
 const params=new Map();for(const p of workflow.params){if(typeof p.name!=='string'||!/^param_[1-9][0-9]*$/.test(p.name)||params.has(p.name)||p.secret!==false||p.required!==true||Object.hasOwn(p,'example')||Object.hasOwn(p,'scrubTerms'))throw Error('Parâmetro BrowserLearn inválido.');params.set(p.name,p);}
 const used=new Set(),fields=new Set(),steps=[];
 for(const step of workflow.steps.slice(1)){
  if(step.action!=='type'||step.url!==undefined&&step.url!==url||!Array.isArray(step.framePath)||step.framePath.length||step.expected?.urlPath!==undefined&&step.expected.urlPath!==url||!params.has(step.param)||used.has(step.param)||step.locator?.kind!=='css'||!Array.isArray(step.fallbacks)||step.fallbacks.length)throw Error('Ação BrowserLearn não permitida.');
  const input=Object.keys(FIELDS).find(k=>step.locator.css==='#'+FIELDS[k]);if(!input||fields.has(input))throw Error('Campo BrowserLearn não permitido.');fields.add(input);used.add(step.param);
  steps.push({kind:'fill',input,template:'{{'+input+'}}',selector:{css:step.locator.css},url,critical:false});
 }
 return steps;
}
export async function compileBrowserLearnSkill({dataDir,skill,port=4177,load=null}){
 const input=prepareBrowserLearnRecording(skill,port);
 if(!load){
  const root=path.join(path.resolve(dataDir),'external-mcp','browserlearn');const dir=path.join(root,'node_modules','@browserlearn','core');
  const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));if(pkg.name!=='@browserlearn/core'||pkg.version!=='0.1.0')throw Error('Versão BrowserLearn não verificada.');
  const require=createRequire(path.join(root,'package.json'));load=async name=>import(pathToFileURL(require.resolve(name)).href);
 }
 const {compileRecording}=await load('@browserlearn/core/compile');const {toPublicWorkflow}=await load('@browserlearn/core/public');
 const workflow=toPublicWorkflow(compileRecording(input.recording,input.raw,{now:input.now}));
 const steps=importBrowserLearnWorkflow(workflow,port);
 if(JSON.stringify(steps.map(s=>s.selector.css))!==JSON.stringify(input.raw.map(s=>s.selectors.css)))throw Error('Compilação BrowserLearn diverge da gravação autorizada.');
 return {workflow,steps};
}
