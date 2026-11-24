import os from 'node:os';
import {resolveDataDir,acquireInstanceLock} from '../src/config.js';
import {Store} from '../src/store.js';
import {AiRouter} from '../src/ai/router.js';
import {smokeExternalIntegrations,withSmokeLease} from '../src/integrations/external-smoke.js';

if(!process.argv.includes('--consent'))throw Error('Execute com consentimento explícito e feche o Desapega antes.');
if(os.freemem()<4*1024**3)throw Error('Homologação externa requer ao menos 4 GiB de RAM livre.');
process.env.DESAPEGA_LIVE_PUBLISHING='false';
const dataDir=resolveDataDir();
const result=await withSmokeLease(dataDir,acquireInstanceLock,async()=>{
 let store,ai;
 try{
  store=new Store(dataDir);
  ai=new AiRouter({store,dataDir});
  await ai.restoreManagedRuntime();
  return await smokeExternalIntegrations({dataDir,registry:ai.registry,runtimeOwned:()=>ai.isManagedRuntimeOwned(),inventory:async()=>await ai.isManagedRuntimeOwned()&&ai.modelProvisioner.endpoint()==='http://127.0.0.1:11434/v1'?ai.modelProvisioner.inventory():null});
 }finally{try{await ai?.closeManagedRuntime();}finally{store?.close();}}
});
console.log(JSON.stringify(result,null,2));
if(!result.ok)process.exitCode=1;
