import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {resolveDataDir} from '../src/config.js';
import {MCP_PACKAGES,LocalMcpIntegrations} from '../src/integrations/local-mcp.js';
const provider=process.argv[2];
if(!Object.hasOwn(MCP_PACKAGES,provider)||!process.argv.includes('--consent'))throw Error('Use npm run mcp:install -- marketplace|browserlearn --consent');
const dataDir=resolveDataDir(),cwd=path.join(dataDir,'external-mcp',provider),def=MCP_PACKAGES[provider];fs.mkdirSync(cwd,{recursive:true});
const npm=process.env.npm_execpath;if(!npm)throw Error('Execute por npm run.');
fs.writeFileSync(path.join(cwd,'package.json'),JSON.stringify({name:'desapega-mcp-'+provider,private:true,dependencies:{[def.name]:def.version}},null,2));
for(const args of [['install','--package-lock-only','--ignore-scripts'],['audit','--audit-level=high'],['ci','--ignore-scripts']]){const r=spawnSync(process.execPath,[npm,...args],{cwd,stdio:'inherit',shell:false});if(r.status!==0)throw Error('Instalação/auditoria MCP falhou.');}
console.log(JSON.stringify(await new LocalMcpIntegrations({dataDir,enabled:true}).probe(provider)));
