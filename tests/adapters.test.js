import test from 'node:test';
import assert from 'node:assert/strict';
import {olxAdapter,facebookAdapter} from '../src/platforms/adapters.js';

test('adaptadores independentes expõem apenas capacidades reais',async()=>{
  for(const adapter of [olxAdapter,facebookAdapter]) {
    const caps=adapter.capabilities();
    assert.equal(caps.createLocalDraft,true);
    assert.equal(caps.publishLive,false);
    assert.equal(caps.sendMessage,false);
    await assert.rejects(()=>adapter.publish());
    await assert.rejects(()=>adapter.sendMessage());
  }
  assert.notEqual(olxAdapter.platform.id,facebookAdapter.platform.id);
});
test('inspeção da página não lê mensagens nem senhas',async()=>{
  const mock={url:()=> 'https://www.olx.com.br/anunciar',title:async()=> 'Publicar',
    locator:(q)=>{assert.match(q,/not\(\[type="password"\]\)/);return {count:async()=>4}},
    getByRole:()=>({count:async()=>2})};
  const result=await olxAdapter.inspectCurrentPage(mock);
  assert.equal(result.fields,4);
  assert.equal(result.buttons,2);
  assert.equal(result.status,'read_only_inspection');
});
