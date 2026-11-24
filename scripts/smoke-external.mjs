import os from 'node:os';
import {resolveDataDir,acquireInstanceLock,releaseInstanceLock} from '../src/config.js';
import {Store} from '../src/store.js';
import {AiRouter} from '../src/ai/router.js';
import {smokeExternalIntegrations} from '../src/integrations/external-smoke.js';

if(!process.argv.includes('--consent'))throw Error('Execute com consentimento explícito e feche o Desapega antes.');
if(os.freemem()<4*1024**3)throw Error('Homologação externa requer ao menos 4 GiB de RAM livre.');
process.env.DESAPEGA_LIVE_PUBLISHING='false';
const dataDir=resolveDataDir();const lease=acquireInstanceLock(dataDir);
let store;
try{
 store=new Store(dataDir);
 const ai=new AiRouter({store,dataDir});
 const result=await smokeExternalIntegrations({dataDir,registry:ai.registry,inventory:()=>ai.modelProvisioner.endpoint()==='http://127.0.0.1:11434/v1'?ai.modelProvisioner.inventory():null});
 console.log(JSON.stringify(result,null,2));
 if(!result.ok)process.exitCode=1;
}finally{store?.close();releaseInstanceLock(lease);}
