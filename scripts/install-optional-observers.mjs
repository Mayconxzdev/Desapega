import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {invalidateInstallProof,writeInstallProof} from '../src/integrations/install-proof.js';
import {resolveDataDir} from '../src/config.js';
if(!process.argv.includes('--consent'))throw Error('Instalação opcional exige consentimento: npm run observers:install -- --consent');
if(!process.env.npm_execpath||!path.isAbsolute(process.env.npm_execpath))throw Error('Execute pelo npm.');
const requested=process.argv.find(x=>x.startsWith('--provider='))?.slice(11);
const providers=requested?[requested]:['stagehand','midscene'];
if(providers.some(p=>!['stagehand','midscene'].includes(p)))throw Error('SDK desconhecido.');
let failed=0;
for(const provider of providers){
 const root=path.join(resolveDataDir(),'external-observers',provider);
 const manifest=fileURLToPath(new URL('../integrations/optional-observers/'+provider+'.json',import.meta.url));
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 invalidateInstallProof(root);
 fs.copyFileSync(manifest,path.join(root,'package.json'));
 const run=args=>{const r=spawnSync(process.execPath,[process.env.npm_execpath,...args],{cwd:root,env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:path.join(root,'browsers','node')},stdio:'inherit',shell:false,windowsHide:true,timeout:600000});if(r.error||r.status!==0)throw Error('Instalação/auditoria não aprovada: '+args[0]);};
 try{
  run(['install','--package-lock-only','--ignore-scripts','--no-fund','--no-audit']);
  run(['audit','--audit-level=high']);
  run(['ci','--ignore-scripts','--no-fund']);
  if(provider==='midscene')run(['exec','--offline','--','playwright','install','chromium']);
  writeInstallProof(root,'node-observers:'+provider);
  console.log(provider+': instalação auditada; smoke real ainda necessário.');
 }catch(e){failed++;console.error(provider+': '+e.message);}
}
if(failed)process.exitCode=1;
