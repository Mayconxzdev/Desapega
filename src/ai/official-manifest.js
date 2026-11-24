import { createHash } from 'node:crypto';

const HOST = 'https://registry.ollama.ai';
const MAX_MANIFEST_BYTES = 262144;
const digestPattern = /^sha256:[a-f0-9]{64}$/i;

export async function resolveOfficialManifest(tag, { fetcher = fetch } = {}) {
  if (typeof tag !== 'string' || !/^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/i.test(tag) || /cloud/i.test(tag)) throw new Error('Tag local inválida.');
  const [model, version] = tag.split(':');
  const url = HOST + '/v2/library/' + encodeURIComponent(model) + '/manifests/' + encodeURIComponent(version);
  const response = await fetcher(url, { redirect:'error', signal:AbortSignal.timeout(10000), headers:{accept:'application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json'} });
  if (!response.ok || !response.body) throw new Error('Manifesto oficial indisponível.');
  const reader=response.body.getReader();
  let total=0;const chunks=[];
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>MAX_MANIFEST_BYTES) throw new Error('Manifesto excede limite.');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(()=>{}); }
  const bytes=Buffer.concat(chunks);
  const hash=createHash('sha256').update(bytes).digest('hex');
  const advertised=response.headers.get('docker-content-digest');
  if(advertised && advertised.toLowerCase()!=='sha256:'+hash) throw new Error('Digest do registro não confere.');
  const manifest=JSON.parse(bytes.toString('utf8'));
  if(manifest.schemaVersion!==2 || !manifest.config || !Array.isArray(manifest.layers) || !manifest.layers.length || manifest.layers.length>1000) throw new Error('Formato de manifesto não suportado.');
  const blobs=[manifest.config,...manifest.layers];
  if(blobs.some(x=>!digestPattern.test(x?.digest) || !Number.isSafeInteger(x.size) || x.size<0)) throw new Error('Blobs do manifesto inválidos.');
  if(!manifest.layers.some(x=>/application\/vnd\.ollama\.image\.(model|projector)/i.test(x.mediaType||''))) throw new Error('Modelo local não confirmado no manifesto.');
  const sizeBytes=[...new Map(blobs.map(x=>[x.digest,x.size])).values()].reduce((a,b)=>a+b,0);
  if(!Number.isSafeInteger(sizeBytes) || sizeBytes<=0)throw new Error('Tamanho do modelo inválido.');
  return {tag,digest:hash,sizeBytes,source:HOST};
}
