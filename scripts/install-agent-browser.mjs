import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {agentBrowserInstalled} from '../src/automation/agent-browser-observer.js';
import {resolveDataDir} from '../src/config.js';
import {invalidateInstallProof,writeInstallProof} from '../src/integrations/install-proof.js';
if(!process.argv.includes('--consent'))throw Error('Instalação exige --consent');
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Agent Browser homologado somente em Windows x64.');
if(!process.env.npm_execpath||!path.isAbsolute(process.env.npm_execpath))throw Error('Execute pelo npm.');
const root=path.join(resolveDataDir(),'agent-browser');
fs.mkdirSync(root,{recursive:true,mode:0o700});
invalidateInstallProof(root);
const manifest={name:'desapega-agent-browser',version:'1.0.0',private:true,dependencies:{'agent-browser':'0.44.0'}};
fs.writeFileSync(path.join(root,'package.json'),JSON.stringify(manifest,null,2)+'\n');
for(const args of [['install','--package-lock-only','--ignore-scripts','--no-fund'],['audit','--audit-level=low'],['ci','--ignore-scripts','--no-fund']]){
 const run=spawnSync(process.execPath,[process.env.npm_execpath,...args],{cwd:root,stdio:'inherit',shell:false,windowsHide:true,timeout:600000});
 if(run.error||run.status!==0)throw Error('Instalação/auditoria não aprovada: '+args[0]);
}
const binary=path.join(root,'node_modules','@agent-browser','cli-win32-x64-msvc','bin','agent-browser.exe');
const version=spawnSync(binary,['--version'],{encoding:'utf8',windowsHide:true,timeout:10000});
if(version.error||version.status!==0||version.stdout.trim()!=='agent-browser 0.44.0')throw Error('Executável não corresponde à versão esperada.');
writeInstallProof(root,'agent-browser');
if(!agentBrowserInstalled(root)){invalidateInstallProof(root);throw Error('Agent Browser binary integrity mismatch');}
console.log('Agent Browser instalado e auditado. Observação sintética de laboratório; não concede permissões externas.');
