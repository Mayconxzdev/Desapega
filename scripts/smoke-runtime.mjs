import {createRequire} from 'node:module';
import {resolveDataDir,acquireInstanceLock} from '../src/config.js';
import {Store} from '../src/store.js';
import {AiRouter} from '../src/ai/router.js';
import {withSmokeLease} from '../src/integrations/external-smoke.js';
import {smokeVerifiedRuntime} from '../src/integrations/runtime-smoke.js';

if(!process.argv.includes('--consent'))throw Error('Consentimento explícito e aplicativo encerrado exigidos.');
process.env.DESAPEGA_LIVE_PUBLISHING='false';
const dataDir=resolveDataDir(),require=createRequire(import.meta.url);
const result=await withSmokeLease(dataDir,acquireInstanceLock,async()=>{
 let store,ai,browser;
 try{
  store=new Store(dataDir);ai=new AiRouter({store,dataDir});
  if(ai.modelProvisioner.endpoint()!=='http://127.0.0.1:11434/v1')throw Error('O smoke físico exige Ollama loopback padrão.');
  await ai.restoreManagedRuntime();
  return await smokeVerifiedRuntime({registry:ai.registry,runtimeOwned:()=>ai.isManagedRuntimeOwned(),inventory:async()=>await ai.isManagedRuntimeOwned()?ai.modelProvisioner.inventory():null,benchmark:opts=>ai.runBenchmark(opts),visualProbe:async model=>{
   const {chromium}=require('playwright');
   browser=await chromium.launch({headless:true,chromiumSandbox:true});
   const page=await browser.newPage({viewport:{width:900,height:520}});
   await page.setContent('<style>body{font:24px Arial;margin:40px}label,input,textarea{display:block;margin:12px 0;width:450px}</style><label for="description">Descrição do produto</label><textarea id="description"></textarea><label for="price">Preço de venda</label><input id="price"><label for="title">Nome do aparelho</label><input id="title">');
   const screenshotBase64=(await page.screenshot()).toString('base64');
   const cases=[];
   for(const [target,label] of [['title','Nome do aparelho'],['price','Preço de venda'],['description','Descrição do produto']]){
    const start=performance.now();
    // A production-strength identity check, using exclusively a synthetic local form.
    const proposal=await ai.suggestSelector({platform:'facebook',step:{kind:'fill',input:target,selector:{}},snapshot:'',screenshotBase64});
    const value=proposal?.selector?.label??proposal?.selector?.placeholder;
    const normalize=v=>String(v||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
    cases.push({target,model:proposal?.model??null,ok:proposal?.model===model.tag&&normalize(value)===normalize(label),latencyMs:Math.round(performance.now()-start)});
   }
   return cases;
  }});
 }finally{try{await browser?.close();}finally{try{await ai?.closeManagedRuntime();}finally{store?.close();}}}
});
console.log(JSON.stringify(result,null,2));
if(!result.ok)process.exitCode=1;
