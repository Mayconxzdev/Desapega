import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {invalidateInstallProof,writeInstallProof} from '../src/integrations/install-proof.js';
import {resolveDataDir} from '../src/config.js';
import {MCP_PACKAGES,LocalMcpIntegrations} from '../src/integrations/local-mcp.js';
const provider=process.argv[2];
if(!Object.hasOwn(MCP_PACKAGES,provider)||!process.argv.includes('--consent'))throw Error('Use npm run mcp:install -- marketplace|browserlearn --consent');
const dataDir=resolveDataDir(),cwd=path.join(dataDir,'external-mcp',provider),def=MCP_PACKAGES[provider];fs.mkdirSync(cwd,{recursive:true});
const npm=process.env.npm_execpath;if(!npm)throw Error('Execute por npm run.');
const run=(exe,args,dir,{capture=false}={})=>{const r=spawnSync(exe,args,{cwd:dir,stdio:capture?'pipe':'inherit',encoding:'utf8',shell:false,windowsHide:true,timeout:600000});if(r.error||r.status!==0)throw Error('Instalação/auditoria MCP falhou.');return r.stdout?.trim();};
const runNpm=(args,dir)=>run(process.execPath,[npm,...args],dir);
if(provider==='marketplace'){
 const installDir=path.join(cwd,'node_modules',def.name);
 if(fs.existsSync(installDir))throw Error('Já existe instalação Marketplace; remova manualmente apenas essa pasta antes de reinstalar.');
 fs.mkdirSync(path.dirname(installDir),{recursive:true});
 const staging=fs.mkdtempSync(path.join(cwd,'staging-'));
 try{
  run('git',['clone','--no-checkout',def.spec,staging],cwd);
  run('git',['checkout','--detach',def.revision],staging);
  if(run('git',['rev-parse','HEAD'],staging,{capture:true})!==def.revision)throw Error('Revisão Marketplace divergente.');
  // Audited lockfile patch for the pinned upstream revision; prefer pinned lockfile updates over destructive audit overrides.
  const patch=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../integrations/marketplace-mcp/security-dependencies.patch');
  run('git',['apply','--check',patch],staging);run('git',['apply',patch],staging);
  runNpm(['ci','--ignore-scripts','--no-fund'],staging);runNpm(['audit','--audit-level=high'],staging);
  runNpm(['run','build'],staging);
  writeInstallProof(staging,'mcp:'+provider);
  fs.renameSync(staging,installDir);
 }catch(error){fs.rmSync(staging,{recursive:true,force:true,maxRetries:3});throw error;}
}else{
 invalidateInstallProof(cwd);
 fs.writeFileSync(path.join(cwd,'package.json'),JSON.stringify({name:'desapega-mcp-'+provider,private:true,dependencies:{[def.name]:def.version}},null,2));
 for(const args of [['install','--package-lock-only','--ignore-scripts'],['audit','--audit-level=high'],['ci','--ignore-scripts']])runNpm(args,cwd);
 writeInstallProof(cwd,'mcp:'+provider);
}
try{console.log(JSON.stringify(await new LocalMcpIntegrations({dataDir,enabled:true}).probe(provider)));}catch(error){invalidateInstallProof(provider==='marketplace'?path.join(cwd,'node_modules',def.name):cwd);throw error;}
