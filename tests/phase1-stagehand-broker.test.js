import test from 'node:test';
import assert from 'node:assert/strict';
import {createStagehandBroker} from '../src/automation/stagehand-broker.js';
import {stagehandGenerate} from '../src/automation/optional-observer-worker.mjs';
test('Stagehand broker accepts only scoped requests and verified runtime identity',async()=>{
 let owned=true,calls=0;
 const broker=await createStagehandBroker({model:'fixture:local',owned:async()=>owned,fetcher:async(url,init)=>{calls++;assert.equal(url.href,'http://127.0.0.1:11434/api/chat');const b=JSON.parse(init.body);assert.equal(b.model,'fixture:local');assert.equal(b.options.num_predict,256);return Response.json({model:b.model,message:{content:'{"reference":"F2"}'}});}});
 try{
  const request={model:'fixture:local',ollamaBaseUrl:broker.url,brokerToken:broker.token};
  const params={responseFormat:{type:'json_schema',schema:{type:'object',properties:{reference:{type:'string'}}}},messages:[{role:'user',content:{type:'text',text:'Synthetic field'}}]};
  await assert.rejects(stagehandGenerate({...request,brokerToken:'0'.repeat(64)},params));assert.equal(calls,0);
  await assert.rejects(stagehandGenerate({...request,model:'other:local'},params));assert.equal(calls,0);
  const result=await stagehandGenerate(request,params);assert.deepEqual(result.structuredContent,{reference:'F2'});assert.equal(calls,1);
  owned=false;await assert.rejects(stagehandGenerate(request,params));assert.equal(calls,1);
 }finally{await broker.close();}
});
