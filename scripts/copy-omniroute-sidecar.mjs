import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const release={version:'3.8.55',revision:'73474694a020ee7e1d922da5b0a0ac292960b75d',next:'16.4.6'};
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const sha256=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export function copyOmniRouteSidecar(source, destination) {
  if(!path.isAbsolute(source)||!fs.statSync(source,{throwIfNoEntry:false})?.isDirectory())throw Error('Informe o checkout absoluto do OmniRoute para o sidecar.');
  const git=args=>execFileSync('git',['-C',source,...args],{encoding:'utf8',timeout:15000,windowsHide:true}).trim();
  if(git(['rev-parse','HEAD'])!==release.revision||git(['status','--porcelain','--untracked-files=no']))throw Error('Checkout do OmniRoute diverge da revisão auditada.');

  const manifest=readJson(path.join(source,'package.json'));
  const lock=readJson(path.join(source,'package-lock.json'));
  const reportFile=path.join(source,'desapega-source-audit.json');
  const reportStat=fs.statSync(reportFile,{throwIfNoEntry:false});
  if(!reportStat?.isFile()||Date.now()-reportStat.mtimeMs>7*24*60*60_000)throw Error('A auditoria de produção do OmniRoute está ausente ou vencida.');
  const audit=readJson(reportFile);
  if(manifest.version!==release.version||lock.packages?.['node_modules/next']?.version!==release.next||
      audit.error||audit.metadata?.vulnerabilities?.total!==0)throw Error('O OmniRoute não passou na auditoria de produção.');

  const buildRoot=path.join(source,'.build','next','standalone');
  const runtimeNext=path.join(buildRoot,'node_modules','next','package.json');
  if(!fs.statSync(path.join(buildRoot,'server.js'),{throwIfNoEntry:false})?.isFile()||
     !fs.statSync(runtimeNext,{throwIfNoEntry:false})?.isFile()||
     readJson(runtimeNext).version!==release.next)throw Error('Compile o standalone auditado do OmniRoute neste Windows.');

  const realBuild=fs.realpathSync(buildRoot);
  fs.cpSync(buildRoot,destination,{recursive:true,errorOnExist:true,force:false,filter:file=>{
    if(/^(?:\.git|\.env(?:\.|$)|desapega-source-audit\.json|.*\.(?:sqlite(?:-.*)?|db|log)$)/i.test(path.basename(file)))return false;
    const real=fs.realpathSync(file);
    if(real!==realBuild&&!real.startsWith(realBuild+path.sep))throw Error('Artefato do OmniRoute contém um vínculo externo.');
    if(fs.lstatSync(file).isSymbolicLink())throw Error('O build standalone do OmniRoute ainda contém vínculos simbólicos.');
    return true;
  }});
  fs.copyFileSync(path.join(source,'LICENSE'),path.join(destination,'LICENSE.omniroute'));
  fs.writeFileSync(path.join(destination,'desapega-omniroute.json'),JSON.stringify({
    ...release,manifestSha256:sha256(path.join(source,'package.json')),lockSha256:sha256(path.join(source,'package-lock.json')),
    auditSha256:sha256(reportFile),launcher:'server.js',
  },null,2));
}
