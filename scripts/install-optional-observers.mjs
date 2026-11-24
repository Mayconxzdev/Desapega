import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { resolveDataDir } from '../src/config.js';

if(!process.argv.includes('--consent'))throw Error('Instalação opcional exige consentimento explícito: npm run observers:install -- --consent');
if(!process.env.npm_execpath || !path.isAbsolute(process.env.npm_execpath))throw Error('Execute pelo npm run observers:install.');
const root=path.join(resolveDataDir(),'external-observers');
const source=fileURLToPath(new URL('../integrations/optional-observers/package.json',import.meta.url));
fs.mkdirSync(root,{recursive:true,mode:0o700});
fs.copyFileSync(source,path.join(root,'package.json'));
const run=args=>{const result=spawnSync(process.execPath,[process.env.npm_execpath,...args],{cwd:root,env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:path.join(root,'browsers','node')},stdio:'inherit',shell:false,windowsHide:true,timeout:600000});if(result.error||result.status!==0)throw Error('Instalação/auditoria não aprovada: '+args[0]);};
run(['install','--package-lock-only','--ignore-scripts','--no-fund']);
run(['audit','--audit-level=high']);
run(['ci','--ignore-scripts','--no-fund']);
run(['exec','--offline','--','playwright','install','chromium']);
console.log('Pacotes instalados. Ainda é necessário validar os SDKs com modelo local real no laboratório; não habilita publicação.');
