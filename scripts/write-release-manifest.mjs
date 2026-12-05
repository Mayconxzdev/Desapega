// A release manifest is written only for a verified technical candidate.
// It cannot confer commercial evidence or turn a fixture into a live sale.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sourceReleaseId,verifyTechnicalArtifact} from '../src/autonomy/evidence.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const [installerArg,qualificationArg,integrityArg,nativeArg]=process.argv.slice(2);
if([installerArg,qualificationArg,integrityArg,nativeArg].some(x=>!x)){
 throw Error('Use: node scripts/write-release-manifest.mjs <installer.exe> <qualification-dir> <integrity.json> <native.json>');
}
const installer=path.resolve(installerArg);
if(path.dirname(installer).toLowerCase()!==path.join(root,'releases').toLowerCase()||
   !/^Desapega-.+-candidate\.exe$/i.test(path.basename(installer))){
 throw Error('Only a release candidate inside releases/ may be finalized.');
}
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const meta=JSON.parse(fs.readFileSync(path.resolve(qualificationArg,'qualification.json'),'utf8'));
const artifact=path.resolve(qualificationArg,'qualification-artifact.json');
const integrity=JSON.parse(fs.readFileSync(path.resolve(integrityArg),'utf8'));
const native=JSON.parse(fs.readFileSync(path.resolve(nativeArg),'utf8'));
const config=JSON.parse(fs.readFileSync(path.join(root,'src-tauri','tauri.conf.json'),'utf8'));
const expectedRelease=sourceReleaseId(root);
const checksum=sha(installer);
if(!fs.statSync(installer).isFile()||fs.statSync(installer).size<1_000_000)throw Error('Installer absent or incomplete');
if(meta.releaseId!==expectedRelease)throw Error('Qualification belongs to another source revision');
if(!verifyTechnicalArtifact(meta,artifact))throw Error('Technical report invalid');
if(meta.kind!=='technical'||meta.scope!=='isolated-qa'||meta.tests?.full!==true||
   meta.tests?.tests!==meta.tests?.pass||meta.tests?.fail||meta.tests?.skipped||meta.tests?.cancelled||meta.tests?.todo||
   meta.audit?.root!==0||meta.audit?.frontend!==0)throw Error('Incomplete technical qualification');
if(integrity.Sha256?.toUpperCase()!==checksum||!Number.isSafeInteger(integrity.MatchingSidecarFiles)||
   integrity.MatchingSidecarFiles<200||integrity.CommercialProof!==false)throw Error('Installer integrity report mismatch');
if(!['NotSigned','Valid'].includes(integrity.Signature))throw Error('Unexpected signer status');
if(native.packageSha256?.toUpperCase()!==checksum||native.signature!==integrity.Signature||
   native.result!=='pass'||native.nativeWindow!==true||native.ownSidecar!==true||
   native.authEnforced!==true||native.databaseIsolated!==true||native.commercialProof!==false||
   !Number.isSafeInteger(native.uiElements)||native.uiElements<20||native.version!==config.version)throw Error('Native UI QA mismatch');
const gitHead=execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
const sourceCommitVerified=/^[a-f0-9]{40}$/.test(gitHead);
if(!sourceCommitVerified)throw Error('Source commit unavailable');
const manifest={
 schema:'desapega.technical-candidate.v1',
 generatedAt:new Date().toISOString(),
 app:'Desapega',
 identifier:config.identifier,
 version:config.version,
 architecture:'windows-x64',
 gitCommit:gitHead,
 sourceReleaseId:expectedRelease,
 installer:path.basename(installer),
 installerBytes:fs.statSync(installer).size,
 sha256:checksum,
 authenticode:integrity.Signature,
 packageFilesVerified:integrity.MatchingSidecarFiles,
 tests:{scope:'isolated-qa',files:meta.tests.files,pass:meta.tests.pass,fail:0,skipped:0,cancelled:0,todo:0},
 npmAuditProduction:{root:0,frontend:0},
 technicalArtifactSha256:meta.artifactSha256.toUpperCase(),
 nativeApp:{window:true,uiElements:native.uiElements,authEnforced:true,ownedSidecar:true,isolatedDatabase:true,processMemoryMiB:native.processMemoryMiB},
 commercialProof:false,
 autonomyA4:false,
 instructions:'Read docs/v1/43-PRIMEIRO-USO-OUTRO-PC.md; real OLX/Facebook actions require authorized account setup and independent verification.',
 warning:integrity.Signature==='NotSigned'?'Windows Authenticode signature unavailable; do not disable antivirus or SmartScreen.':null
};
const output=installer.replace(/\.exe$/i,'.manifest.json');
fs.writeFileSync(output,JSON.stringify(manifest,null,2)+'\n',{encoding:'utf8',flag:'wx'});
console.log(JSON.stringify({manifest:output,sha256:checksum,gitHead,technicalPass:meta.tests.pass,commercialProof:false}));
