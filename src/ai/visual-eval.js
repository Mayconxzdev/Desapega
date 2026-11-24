import { deflateSync } from 'node:zlib';

function crc32(bytes) {
  let crc=0xffffffff;
  for(const b of bytes){crc^=b;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}
function chunk(name,body) {
  const type=Buffer.from(name),length=Buffer.alloc(4),crc=Buffer.alloc(4);
  length.writeUInt32BE(body.length);crc.writeUInt32BE(crc32(Buffer.concat([type,body])));
  return Buffer.concat([length,type,body,crc]);
}
// Tiny synthetic image, generated locally. No buyer or account information is used.
export function colorFixture(color) {
  const width=96,height=96,header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
  const rgb={red:[230,30,30],blue:[20,50,230],green:[20,190,40]}[color];
  if(!rgb)throw new Error('Cor de teste inválida.');
  const rows=Buffer.alloc(height*(1+width*3));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*(1+width*3)+1+x*3;const pixel=x>=12&&x<84&&y>=12&&y<84?rgb:[255,255,255];
    rows[i]=pixel[0];rows[i+1]=pixel[1];rows[i+2]=pixel[2];
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
export async function runVisionBenchmark(runner,{provider,modelId}={}) {
  const results=[];
  for(const [color,answer] of [['red','vermelho'],['blue','azul'],['green','verde']]){
    const image=colorFixture(color).toString('base64');
    const start=performance.now();let output=null;
    try{output=await runner([{role:'user',content:[{type:'text',text:'Qual é a cor do quadrado central? Responda somente com uma palavra: vermelho, azul ou verde.'},{type:'image_url',image_url:{url:'data:image/png;base64,'+image}}]}]);}catch{}
    const text=String(output?.text||'').trim().toLowerCase().replace(/[.!"']/g,'');
    const ok=output?.provider===provider && output?.model===modelId && text===answer;
    results.push({case:color,ok,latencyMs:Number((performance.now()-start).toFixed(2))});
  }
  return {passed:results.every(r=>r.ok),passedCases:results.filter(r=>r.ok).length,totalCases:results.length,results};
}
