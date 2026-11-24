import os from 'node:os';
import fs from 'node:fs';

const digestOf = value => String(value || '').toLowerCase().replace(/^sha256:/, '');
const validDigest = value => /^[a-f0-9]{64}$/.test(digestOf(value));
const validTag = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/i.test(value) && !/cloud/i.test(value);

function localOrigin(endpoint) {
  const url = new URL(endpoint);
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password) throw new Error('Runtime local obrigatório.');
  return url.origin;
}

export class LocalModelProvisioner {
  constructor({ registry, store = null, endpoint, dataDir, benchmark, resolveManifest = null, fetcher = fetch, memoryMb = () => Math.floor(os.freemem() / 1048576), diskMb = () => {
    const s = fs.statfsSync(dataDir || os.homedir());
    return Math.floor(s.bavail * s.bsize / 1048576);
  } } = {}) {
    this.registry = registry; this.store = store; this.endpoint = endpoint; this.benchmark = benchmark;
    this.fetcher = fetcher; this.memoryMb = memoryMb; this.diskMb = diskMb; this.resolveManifest = resolveManifest;
    this.active = null; this.last = null;
  }
  status() { return { active: this.active?.modelId ?? null, last: this.last || this.store?.getSetting('ai.provision.last', null) || null }; }
  async request(path, { method = 'GET', body, timeout = 5000 } = {}) {
    const url = new URL(path, localOrigin(this.endpoint()));
    const response = await this.fetcher(url, { method, redirect: 'error', signal: AbortSignal.timeout(timeout), ...(body ? { headers: {'content-type':'application/json'}, body: JSON.stringify(body) } : {}) });
    if (!response.ok) throw new Error('Runtime local HTTP ' + response.status);
    return response.json();
  }
  async inventory() {
    try {
      const version = await this.request('/api/version');
      const result = await this.request('/api/tags');
      return { available: typeof version.version === 'string' && Array.isArray(result.models), version: version.version || null, models: (result.models || []).filter(m=>validTag(m.name || m.model)).map(m=>({ tag:m.name || m.model, digest:validDigest(m.digest)?digestOf(m.digest):null, size:Number(m.size)||0 })) };
    } catch { return {available:false,version:null,models:[]}; }
  }
  candidates({ modelId, requireVision = false, allowDownload = false } = {}) {
    const entries = this.registry.getCatalog().filter(m => !m.canary && Number.isFinite(m.minFreeMemoryMb) && m.minFreeMemoryMb > 0 && m.minFreeMemoryMb <= this.memoryMb() && (!requireVision || m.supportsVision) && (!modelId || m.id === modelId));
    const candidates = entries.flatMap(m => (m.runtimeTags || []).filter(validTag).map(tag=>({modelId:m.id, tag, expectedDigest:validDigest(m.runtimeDigests?.[tag])?digestOf(m.runtimeDigests[tag]):null, minimumMb:m.minFreeMemoryMb})));
    return candidates.filter(m=>m.expectedDigest || (allowDownload===true && this.resolveManifest)).sort((a,b)=>a.minimumMb-b.minimumMb);
  }
  choose(options = {}) {
    return this.candidates(options)[0] || null;
  }
  async provision({ modelId, requireVision = false, allowDownload = false } = {}) {
    if (this.active) throw new Error('Provisionamento já em execução.');
    const candidate = this.choose({modelId,requireVision,allowDownload});
    if (!candidate) return this.record({state:'blocked', reason:'no_compatible_pinned_model'});
    this.active = candidate;
    try {
      let inventory = await this.inventory();
      if (!inventory.available) return this.record({state:'blocked',reason:'runtime_missing',modelId:candidate.modelId});
      let official=null;
      if(!candidate.expectedDigest){
        try { official=await this.resolveManifest(candidate.tag); } catch { return this.record({state:'blocked',reason:'official_manifest_unavailable',modelId:candidate.modelId}); }
        if(official?.tag!==candidate.tag || !validDigest(official?.digest))return this.record({state:'blocked',reason:'official_manifest_invalid',modelId:candidate.modelId});
        candidate.expectedDigest=digestOf(official.digest);
      }
      let installed = inventory.models.find(m=>m.tag===candidate.tag);
      if (installed && installed.digest!==candidate.expectedDigest) return this.record({state:'blocked',reason:'digest_mismatch',modelId:candidate.modelId});
      if (!installed) {
        if (allowDownload!==true) return this.record({state:'blocked',reason:'download_consent_required',modelId:candidate.modelId});
        if (this.diskMb()<Math.max(candidate.minimumMb*2,Math.ceil((official?.sizeBytes||0)/1048576*1.2))) return this.record({state:'blocked',reason:'insufficient_disk',modelId:candidate.modelId});
        const result=await this.request('/api/pull',{method:'POST',body:{model:candidate.tag,stream:false},timeout:900000});
        if (result.status!=='success') throw new Error('Download não confirmado.');
        inventory=await this.inventory();
        installed=inventory.models.find(m=>m.tag===candidate.tag);
      }
      if (!installed || installed.digest!==candidate.expectedDigest) return this.record({state:'blocked',reason:'digest_mismatch',modelId:candidate.modelId});
      if (typeof this.benchmark!=='function') return this.record({state:'blocked',reason:'benchmark_unavailable',modelId:candidate.modelId});
      const report=await this.benchmark({provider:'ollama',modelId:candidate.tag,requireVision});
      if (!report.passed || !report.realRuntime || report.modelId!==candidate.tag || report.policyViolations!==0 || (requireVision && report.visionPassed!==true)) return this.record({state:'blocked',reason:'benchmark_failed',modelId:candidate.modelId});
      // A mutable runtime tag might change during evaluation. Check again before activation.
      const verified=(await this.inventory()).models.find(m=>m.tag===candidate.tag);
      if (verified?.digest!==candidate.expectedDigest) return this.record({state:'blocked',reason:'digest_changed',modelId:candidate.modelId});
      if (this.registry.hasActiveSwapLocks()) return this.record({state:'blocked',reason:'active_negotiation',modelId:candidate.modelId});
      this.registry.setActiveModel(candidate.modelId);
      return this.record({state:'ready',modelId:candidate.modelId,tag:candidate.tag,digest:verified.digest,accuracy:report.accuracy,p95Ms:report.p95Ms});
    } catch { return this.record({state:'failed',reason:'runtime_or_benchmark_error',modelId:candidate.modelId}); }
    finally { this.active=null; }
  }
  record(result) {
    this.last={...result,at:new Date().toISOString()};
    this.store?.setSetting('ai.provision.last',this.last);
    return this.last;
  }
}
