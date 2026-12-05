import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {sourceReleaseId,artifactDigest} from '../src/autonomy/evidence.js';
import {validateTapSummary} from './test-phase1.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=process.argv[2];
if(!out||!path.isAbsolute(out)||fs.existsSync(out))throw Error('Informe um novo diretorio absoluto de evidencias.');
const npm=process.env.npm_execpath;
if(!npm||!fs.existsSync(npm))throw Error('Use npm run qualify:autonomy -- <diretorio absoluto novo>.');
fs.mkdirSync(out,{recursive:true});
const releaseId=sourceReleaseId(root);
const env={...process.env,DESAPEGA_LIVE_PUBLISHING:'false'};
const npmrc=path.join(out,'npmrc-empty');fs.writeFileSync(npmrc,'');env.NPM_CONFIG_USERCONFIG=npmrc;
for(const key of Object.keys(env))if(key.toLowerCase()==='npm_config_allow_scripts')delete env[key];
function run(name,args,cwd=root){
 const log=path.join(out,name+'.log');
 const result=spawnSync(process.execPath,[npm,...args],{cwd,env,encoding:'utf8',timeout:30*60*1000,maxBuffer:32*1024*1024});
 const stdout=result.stdout||'',stderr=result.stderr||'';
 fs.writeFileSync(log,stdout,'utf8');fs.writeFileSync(path.join(out,name+'.stderr.log'),stderr,'utf8');
 if(result.error||result.status!==0)throw Error(name+' failed; see '+log);
 return stdout;
}
// Build the exact frontend sources before browser/UI tests; stale dist
// files could otherwise yield false negatives or validate the wrong revision.
run('frontend-build',['--prefix','frontend','run','build']);
const testOutput=run('homologation',['run','test:homologation']);
const t=validateTapSummary(testOutput,0);
const summary=testOutput.match(/^PHASE1_TEST_GATE=(.+)$/m);
const complete=summary?JSON.parse(summary[1]):null;
if(!t.ok||complete?.full!==true||complete?.tests!==t.tests||!Number.isSafeInteger(complete.files)||complete.files<1)throw Error('incomplete_suite');
function audit(name,cwd){
 const raw=run(name,['audit','--omit=dev','--ignore-scripts','--json'],cwd);
 const parsed=JSON.parse(raw);
 if(parsed.error||parsed.metadata?.vulnerabilities?.total!==0)throw Error(name+' not clean');
 return 0;
}
const audits={root:audit('audit-root',root),frontend:audit('audit-frontend',path.join(root,'frontend'))};
if(sourceReleaseId(root)!==releaseId)throw Error('release_changed_during_qualification');
const artifact=path.join(out,'qualification-artifact.json');
const report={kind:'technical',scope:'isolated-qa',releaseId,checkedAt:Date.now(),tests:{full:true,files:complete.files,...Object.fromEntries(['tests','pass','fail','cancelled','skipped','todo'].map(k=>[k,t[k]]))},audit:audits};
fs.writeFileSync(artifact,JSON.stringify({...report,logs:Object.fromEntries(['homologation','audit-root','audit-frontend'].map(name=>[name,artifactDigest(path.join(out,name+'.log'))]))},null,2));
const metadata=path.join(out,'qualification.json');
fs.writeFileSync(metadata,JSON.stringify({...report,artifactSha256:artifactDigest(artifact)},null,2));
console.log(JSON.stringify({ok:true,releaseId,tests:t.tests,metadata,artifact}));
