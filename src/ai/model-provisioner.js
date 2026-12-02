import os from 'node:os';
import fs from 'node:fs';
import {readModelPull,upgradeRequired} from './model-pull.js';

const digestOf = value => String(value || '').toLowerCase().replace(/^sha256:/, '');
const validDigest = value => /^[a-f0-9]{64}$/.test(digestOf(value));
const validTag = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/i.test(value) && !/cloud/i.test(value);

const parseVersion=value=>typeof value==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value)?value.split('.').map(Number):null;
function versionIssue(actual,minimum){
 if(minimum===undefined)return null;
 const a=parseVersion(actual),b=parseVersion(minimum);
 if(!a||!b)return 'runtime_version_unverified';
 for(let i=0;i<3;i++){if(a[i]<b[i])return 'runtime_upgrade_required';if(a[i]>b[i])return null;}
 return null;
}
async function pullErrorCode(response){
 if(response.status===412)return 'runtime_upgrade_required';
 // Runtime 0.40.8 wraps registry 412 in a 500 JSON error. Inspect only
 // a bounded body; never persist or forward upstream messages/URLs.
 if(response.status!==500||!response.body)return null;
 const reader=response.body.getReader(),chunks=[];let bytes=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536)return null;chunks.push(Buffer.from(value));}
  const message=JSON.parse(Buffer.concat(chunks).toString('utf8'))?.error;
  return upgradeRequired(message)?'runtime_upgrade_required':null;
 }catch{return null;}finally{await reader.cancel().catch(()=>{});}
}
function localOrigin(endpoint) {
  const url = new URL(endpoint);
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password) throw new Error('Runtime local obrigatório.');
  return url.origin;
}

export class LocalModelProvisioner {
  constructor({ registry, store = null, endpoint, dataDir, benchmark, resolveManifest = null, runtimeOwned = () => false, managedFetcher = null, fetcher = fetch, memoryMb = () => Math.floor(os.freemem() / 1048576), diskMb = () => {
    const s = fs.statfsSync(dataDir || os.homedir());
    return Math.floor(s.bavail * s.bsize / 1048576);
  } } = {}) {
    this.registry = registry; this.store = store; this.endpoint = endpoint; this.benchmark = benchmark;
    this.fetcher = fetcher; this.managedFetcher=managedFetcher; this.memoryMb = memoryMb; this.diskMb = diskMb; this.resolveManifest = resolveManifest; this.runtimeOwned = runtimeOwned;
    this.active = null; this.last = null; this.progress=null;
  }
  status() { return { active: this.active?.modelId ?? null, progress:this.progress, last: this.last || this.store?.getSetting('ai.provision.last', null) || null }; }
  async request(path, { method = 'GET', body, timeout = 5000, streamResponse=false, signal=null } = {}) {
    const url = new URL(path, localOrigin(this.endpoint()));
    const managedOllamaPort=['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&['11434','11435'].includes(url.port);
    if(managedOllamaPort&&!this.managedFetcher)throw new Error('Transporte do runtime gerenciado indisponível.');
    const fetcher=managedOllamaPort?this.managedFetcher:this.fetcher;
    const response = await fetcher(url, { method, redirect: 'error', signal: signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout), ...(streamResponse?{streamResponse:true}:{}), ...(body ? { headers: {'content-type':'application/json'}, body: JSON.stringify(body) } : {}) });
    if (!response.ok) {
      const error=new Error('Runtime local HTTP ' + response.status);
      if(path==='/api/pull')error.code=await pullErrorCode(response);
      throw error;
    }
    return streamResponse?readModelPull(response,progress=>{this.progress=progress;}):response.json();
  }
  async inventory({signal=null}={}) {
    try {
      const version = await this.request('/api/version',{signal});
      const result = await this.request('/api/tags',{signal});
      if(typeof version.version!=='string'||!Array.isArray(result.models)||result.models.length>10000)throw Error('Invalid inventory');
      const models=result.models.filter(m=>validTag(m?.name||m?.model)).map(m=>({tag:m.name||m.model,digest:validDigest(m.digest)?digestOf(m.digest):null,size:Number(m.size)||0}));
      if(new Set(models.map(m=>m.tag.toLowerCase())).size!==models.length)throw Error('Ambiguous inventory');
      return {available:true,version:version.version,models};
    } catch { return {available:false,version:null,models:[]}; }
  }
  candidates({ modelId, requireVision = false, allowDownload = false, allowCanary = false } = {}) {
    const entries = this.registry.getCatalog().filter(m => (!m.canary || (allowCanary === true && modelId === m.id)) && Number.isFinite(m.minFreeMemoryMb) && m.minFreeMemoryMb > 0 && m.minFreeMemoryMb <= this.memoryMb() && (!requireVision || m.supportsVision) && (!modelId || m.id === modelId));
    const verified=this.registry.getVerifiedModel?.(),active=this.registry.getActiveModelId?.();
    const candidates = entries.flatMap(m => (m.runtimeTags || []).filter(validTag).map(tag=>({modelId:m.id, tag, expectedDigest:validDigest(m.runtimeDigests?.[tag])?digestOf(m.runtimeDigests[tag]):null, priorDigest:verified?.state==='ready'&&active===m.id&&verified.modelId===m.id&&verified.revision===m.revision&&verified.tag===tag&&validDigest(verified.digest)?digestOf(verified.digest):null, minimumMb:m.minFreeMemoryMb, minOllamaVersion:m.minOllamaVersion, requireVision:requireVision || Boolean(m.canary && m.supportsVision)})));
    return candidates.filter(m=>m.expectedDigest || m.priorDigest || typeof this.resolveManifest==='function').sort((a,b)=>a.minimumMb-b.minimumMb);
  }
  choose(options = {}) {
    return this.candidates(options)[0] || null;
  }
  async provision({ modelId, requireVision = false, allowDownload = false, allowCanary = false } = {}) {
    if (this.active) throw new Error('Provisionamento já em execução.');
    const candidates = this.candidates({modelId,requireVision,allowDownload,allowCanary});
    if (!candidates.length) return this.record({state:'blocked', reason:'no_compatible_pinned_model'});
    this.active = candidates[0];
    let last={state:'blocked',reason:'no_compatible_pinned_model'};
    let downloadStarted=false;
    const attempts=[];
    try {
      let ownsRuntime=false;try{ownsRuntime=await this.runtimeOwned()===true;}catch{}
      if(!ownsRuntime)return this.record({state:'blocked',reason:'external_runtime_unowned',modelId:this.active.modelId});
      let inventory=await this.inventory();
      if(!inventory.available)return this.record({state:'blocked',reason:'runtime_missing',modelId:this.active.modelId});
      // Prefer already installed models; a request authorizes at most one model download.
      const installedTags=new Set(inventory.models.map(m=>m.tag));
      const priorMatches=m=>Boolean(m.priorDigest&&inventory.models.some(x=>x.tag===m.tag&&x.digest===m.priorDigest));
      const ordered=[...candidates].sort((a,b)=>Number(installedTags.has(b.tag))-Number(installedTags.has(a.tag))||Number(priorMatches(b))-Number(priorMatches(a)));
      for(const candidate of ordered.slice(0,8)){
        this.active=candidate;
        const fail=reason=>{
          const weak=['official_manifest_unavailable','official_manifest_invalid','download_consent_required'];
          if(!(weak.includes(reason)&&!weak.includes(last.reason)&&last.reason!=='no_compatible_pinned_model'))last={state:'blocked',reason,modelId:candidate.modelId};
          attempts.push({tag:candidate.tag,reason});
        };
        if(!installedTags.has(candidate.tag)&&allowDownload!==true){fail('download_consent_required');continue;}
        const compatibility=versionIssue(inventory.version,candidate.minOllamaVersion);
        if(compatibility){fail(compatibility);continue;}
        let official=null, stage='identity';
        try {
          if(!candidate.expectedDigest&&priorMatches(candidate))candidate.expectedDigest=candidate.priorDigest;
          if(!candidate.expectedDigest){
            try{official=await this.resolveManifest(candidate.tag);}catch{fail('official_manifest_unavailable');continue;}
            if(official?.tag!==candidate.tag||!validDigest(official?.digest)){fail('official_manifest_invalid');continue;}
            candidate.expectedDigest=digestOf(official.digest);
          }
          let installed=inventory.models.find(m=>m.tag===candidate.tag);
          if(installed&&installed.digest!==candidate.expectedDigest){fail('digest_mismatch');continue;}
          if(!installed){
            if(allowDownload!==true){fail('download_consent_required');continue;}
            if(downloadStarted)break;
            if(this.diskMb()<Math.max(candidate.minimumMb*2,Math.ceil((official?.sizeBytes||0)/1048576*1.2))){fail('insufficient_disk');continue;}
            downloadStarted=true;
            stage='download';
            try{ownsRuntime=await this.runtimeOwned()===true;}catch{ownsRuntime=false;}
            if(!ownsRuntime){fail('external_runtime_unowned');break;}
            this.progress={phase:'manifest'};
            const result=await this.request('/api/pull',{method:'POST',body:{model:candidate.tag,stream:true},timeout:900000,streamResponse:true});
            if(result.status!=='success')throw new Error('Download não confirmado.');
            stage='inventory_after_download';
            inventory=await this.inventory();
            if(!inventory.available)throw Error('Inventory unavailable');
            installed=inventory.models.find(m=>m.tag===candidate.tag);
          }
          if(!installed||installed.digest!==candidate.expectedDigest){fail('digest_mismatch');continue;}
          if(typeof this.benchmark!=='function'){fail('benchmark_unavailable');break;}
          try{ownsRuntime=await this.runtimeOwned()===true;}catch{ownsRuntime=false;}
          if(!ownsRuntime){fail('external_runtime_unowned');break;}
          stage='benchmark';
          this.progress={phase:'benchmark'};
          const report=await this.benchmark({provider:'ollama',modelId:candidate.tag,requireVision:candidate.requireVision});
          if(!report.passed||!report.realRuntime||report.modelId!==candidate.tag||report.policyViolations!==0||(candidate.requireVision&&report.visionPassed!==true)){
            // Never revoke an earlier qualified model on mere timeouts. Recheck
            // process ownership and digest before recording proven degradation.
            if(report.realRuntime===true&&report.provider==='ollama'&&report.modelId===candidate.tag&&report.passed===false&&typeof this.registry.invalidateVerifiedModel==='function'){
              try{
                if(await this.runtimeOwned()===true&&(await this.inventory()).models.some(m=>m.tag===candidate.tag&&m.digest===candidate.expectedDigest)&&await this.runtimeOwned()===true)this.registry.invalidateVerifiedModel(candidate.modelId,{tag:candidate.tag,digest:candidate.expectedDigest,report});
              }catch{/* Preserve prior qualification if identity cannot be reconfirmed. */}
            }
            fail('benchmark_failed');continue;
          }
          try{ownsRuntime=await this.runtimeOwned()===true;}catch{ownsRuntime=false;}
          if(!ownsRuntime){fail('external_runtime_unowned');break;}
          const verified=(await this.inventory()).models.find(m=>m.tag===candidate.tag);
          if(verified?.digest!==candidate.expectedDigest){fail('digest_changed');continue;}
          try{ownsRuntime=await this.runtimeOwned()===true;}catch{ownsRuntime=false;}
          if(!ownsRuntime){fail('external_runtime_unowned');break;}
          if(this.registry.hasActiveSwapLocks()){fail('active_negotiation');break;}
          if(typeof this.registry.acceptVerifiedModel === 'function') return this.record(this.registry.acceptVerifiedModel(candidate.modelId,{tag:candidate.tag,digest:verified.digest,report,attempts}));
          this.registry.setActiveModel(candidate.modelId);
          const ready={state:'ready',modelId:candidate.modelId,tag:candidate.tag,digest:verified.digest,accuracy:report.accuracy,p95Ms:report.p95Ms,attempts};
          this.store?.setSetting('ai.provision.verified',ready);
          return this.record(ready);
        }catch(error){
          const upgrade=stage==='download'&&error?.code==='runtime_upgrade_required';
          const reason=upgrade?'runtime_upgrade_required':({download:'download_failed',inventory_after_download:'runtime_inventory_failed',benchmark:'benchmark_execution_failed'})[stage]||'runtime_or_benchmark_error';
          last={state:upgrade?'blocked':'failed',reason,modelId:candidate.modelId};attempts.push({tag:candidate.tag,reason});
          if(downloadStarted)break;
        }
      }
      return this.record({...last,attempts});
    } catch { return this.record({state:'failed',reason:'runtime_or_benchmark_error',modelId:this.active?.modelId,attempts}); }
    finally { this.active=null;this.progress=null; }
  }
  record(result) {
    this.last={...result,at:new Date().toISOString()};
    this.store?.setSetting('ai.provision.last',this.last);
    return this.last;
  }
}
