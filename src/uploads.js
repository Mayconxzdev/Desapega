import fs from 'node:fs';
import path from 'node:path';
import { uid } from './utils.js';

const types = Object.freeze({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'});
export function uploadImage(dataDir,{name='',mime,base64}) {
  if (!Object.hasOwn(types,mime)) throw new Error('Apenas JPG, PNG e WEBP são aceitos.');
  if (typeof base64 !== 'string' || base64.length > 7_100_000) throw new Error('Imagem muito grande.');
  const bytes=Buffer.from(base64,'base64');
  if (!bytes.length || bytes.length>5*1024*1024) throw new Error('Imagem deve ter até 5 MB.');
  const jpg=bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff;
  const png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  const webp=bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
  if (!((mime==='image/jpeg'&&jpg)||(mime==='image/png'&&png)||(mime==='image/webp'&&webp))) {
    throw new Error('O arquivo não corresponde ao formato declarado.');
  }
  const dir=path.join(dataDir,'uploads');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=`${uid()}.${types[mime]}`;
  fs.writeFileSync(path.join(dir,file),bytes,{flag:'wx',mode:0o600});
  return {id:file,url:`/api/media/${file}`,name:String(name).slice(0,120),mime,bytes:bytes.length};
}
export function getImagePath(dataDir,id) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(id)) throw new Error('Imagem inválida.');
  const file=path.join(dataDir,'uploads',id);
  if (!fs.existsSync(file)) throw new Error('Imagem inexistente.');
  return file;
}
export function resolvePhotoPaths(dataDir,photos) {
  if (!Array.isArray(photos)) return [];
  return photos.map(photo => {
    const id=String(photo).split('/').pop();
    return getImagePath(dataDir,id);
  });
}
