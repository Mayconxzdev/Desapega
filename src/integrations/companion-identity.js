import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

/** Public manifest key fixes the unpacked Chromium extension ID across PCs.
 * The manifest contains ONLY a public key; never store an RSA private key in the app.
 */
export function companionExtensionIdentity(extensionDir){
  const manifestPath=path.resolve(extensionDir,'manifest.json');
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  const publicKey=manifest.key;
  if(typeof publicKey!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(publicKey)||publicKey.length<100){
    throw new Error('Companion não tem identidade pública estável no manifesto.');
  }
  const bytes=Buffer.from(publicKey,'base64');
  if(bytes.length<128||bytes.toString('base64')!==publicKey)throw new Error('Chave pública da extensão inválida.');
  const digest=createHash('sha256').update(bytes).digest().subarray(0,16);
  let id='';
  for(const byte of digest){
    id+=String.fromCharCode(97+(byte>>>4),97+(byte&15));
  }
  if(!/^[a-p]{32}$/.test(id))throw new Error('ID de extensão inválido.');
  return Object.freeze({id,version:String(manifest.version||''),extensionDir:path.dirname(manifestPath)});
}
