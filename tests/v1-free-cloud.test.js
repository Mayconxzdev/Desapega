import test from 'node:test';
import assert from 'node:assert/strict';
import { FreeCloudGateway } from '../src/ai/free-cloud.js';

const messages=[{role:'system',content:'Classifique como availability ou unknown.'},{role:'user',content:'Ainda tem?'}];
test('sem credencial, gateway não faz requisição',async()=>{
 const values=new Map(); const store={getSetting:(k,d)=>values.get(k)??d,setSetting:(k,v)=>values.set(k,v)};
 let calls=0;const gateway=new FreeCloudGateway({store,fetcher:async()=>{calls++;throw Error('unexpected')}});
 assert.equal(await gateway.chat(messages),null);assert.equal(calls,0);
 assert.equal(gateway.status().configured,false);
});
test('dados sensíveis e multimodal não são transmitidos',async()=>{
 let calls=0;const gateway=new FreeCloudGateway({fetcher:async()=>{calls++;throw Error('unexpected')}});
 assert.equal(await gateway.chat([{role:'system',content:'classifique'},{role:'user',content:'Meu CPF 12345678901'}]),null);
 assert.equal(await gateway.chat([{role:'system',content:'classifique'},{role:'user',content:[{type:'image_url'}]}]),null);
 assert.equal(calls,0);
});
test('não aceita chave malformada nem muda modelo por parâmetro',()=>{
 const store={getSetting:()=>null,setSetting:()=>{throw Error('unexpected')}};
 const gateway=new FreeCloudGateway({store});
 assert.throws(()=>gateway.configure('paid-key'),/inválida/);
 assert.equal(gateway.status().model,'openrouter/free');
});
