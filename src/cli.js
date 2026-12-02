import readline from 'node:readline/promises';
import {applyAutonomyAdmin} from './autonomy/admin.js';
import { stdin,stdout } from 'node:process';
import { appConfig, acquireInstanceLock } from './config.js';
import { Store } from './store.js';
import { TeachService } from './browser/teach-service.js';
import { workAll } from './worker.js';

const command=process.argv[2]??'doctor';
const config=appConfig();
if(command==='doctor') {
  console.log('Desapega Hybrid — diagnóstico');
  console.log('Node:',process.version);
  console.log('Diretório local:',config.dataDir);
  try { await import('node:sqlite'); console.log('SQLite embutido: OK'); }
  catch { console.log('SQLite embutido: INDISPONÍVEL'); }
  try { await import('playwright'); console.log('Playwright: instalado'); }
  catch { console.log('Playwright: não instalado (ensino por navegador indisponível)'); }
  console.log('OLX/Facebook: aguardando homologação. Nenhuma publicação ao vivo habilitada.');
} else {
  const lease=acquireInstanceLock(config.dataDir);
  if(!lease.acquired)throw new Error('Feche o Desapega antes de executar um comando que altera seus dados.');
  let store;
  try {
    store=new Store(config.dataDir);const teach=new TeachService(store,config);
    if(['autonomy-evidence','autonomy-account-refs','autonomy-incident','autonomy-review-incident'].includes(command)){
      console.log(JSON.stringify(applyAutonomyAdmin(store,command,process.argv.slice(3))));
    } else if(command==='demo') {
      const product=store.addProduct({title:'iPhone 13 128 GB',description:'Exemplo fictício para testar o fluxo local.',price:1900,photos:[],condition:'Usado'});
      const olx=store.addPrepareJob(product.id,'olx');
      const fb=store.addPrepareJob(product.id,'facebook');
      console.log(JSON.stringify({product,olx,fb,results:workAll(store)},null,2));
    } else if(command==='teach') {
      const platform=process.argv[3]||'lab';
      const operation=process.argv[4]||'publish';
      const run=await teach.start(platform,operation);
      console.log('Gravando demonstração:',run);
      const rl=readline.createInterface({input:stdin,output:stdout});
      await rl.question('Realize a demonstração no navegador, depois pressione Enter aqui para concluir...');
      rl.close();
      console.log(JSON.stringify(await teach.stop(run.runId),null,2));
    } else if(command==='replay') {
      const id=process.argv[3];
      const skill=store.getSkill(id);
      if(!skill) throw new Error('Forneça o ID de uma habilidade existente.');
      if(skill.platform!=='lab') throw new Error('Somente o laboratório permite replay nesta etapa.');
      console.log(await teach.replayLab(skill,{title:'Teste',price:1000,description:'Exemplo'}));
    } else throw new Error('Comando desconhecido. Use doctor, demo, teach, replay, autonomy-evidence, autonomy-account-refs, autonomy-incident ou autonomy-review-incident.');
  } finally {try{store?.close();}finally{lease.release();}}
}
