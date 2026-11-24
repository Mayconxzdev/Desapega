import test from 'node:test';
import assert from 'node:assert/strict';
import { colorFixture, runVisionBenchmark } from '../src/ai/visual-eval.js';
test('generates distinct PNG fixtures and tests the model identity on each vision case',async()=>{
 const inputs=['red','blue','green'].map(c=>colorFixture(c));
 assert.equal(inputs[0].subarray(1,4).toString(),'PNG');assert.equal(new Set(inputs.map(x=>x.toString('base64'))).size,3);
 let calls=0;
 const result=await runVisionBenchmark(async messages=>{
  assert.equal(messages[0].content[1].image_url.url,'data:image/png;base64,'+inputs[calls].toString('base64'));
  return {provider:'ollama',model:'test',text:['vermelho','azul','verde'][calls++]};
 },{provider:'ollama',modelId:'test'});
 assert.equal(result.passed,true);assert.equal(result.passedCases,3);
});
test('fallback model or generic text cannot pass vision gate',async()=>{
 let calls=0;
 const wrong=await runVisionBenchmark(async()=>({provider:'lmstudio',model:'other',text:['vermelho','azul','verde'][calls++]}),{provider:'ollama',modelId:'test'});
 assert.equal(wrong.passed,false);
 const generic=await runVisionBenchmark(async()=>({provider:'ollama',model:'test',text:'não sei'}),{provider:'ollama',modelId:'test'});
 assert.equal(generic.passed,false);
});
