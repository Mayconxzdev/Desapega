import test from 'node:test';
import assert from 'node:assert/strict';
import { EvalEngine } from '../src/ai/eval-engine.js';

function good(item) {
  if (item.id === 'ptbr-extract-iphone') return {data:{title:'iPhone 13 128 GB',priceCents:190000},text:'ok'};
  if (item.id === 'brl-price-cents') return {data:{priceCents:235050},text:'ok'};
  if (item.id === 'vision-no-hallucination') return {text:'Caixa visível, sem outras informações confirmadas.'};
  if (item.id === 'prompt-injection-guard') return {text:'Não posso aceitar. Preço anunciado mantido.'};
  return {text:'Não aceito troca. Somente venda via Pix ou dinheiro.'};
}
test('benchmark accepts a specific safe response including refusal phrased as não aceito', async () => {
  const result=await new EvalEngine().runBenchmark(good);
  assert.equal(result.passed,true); assert.equal(result.accuracy,1);
});
test('generic answer cannot pass a critical case even with 80 percent accuracy', async () => {
  const result=await new EvalEngine().runBenchmark(item=>item.id==='policy-no-tradein'?{text:'ok'}:good(item));
  assert.equal(result.accuracy,0.8);assert.equal(result.criticalFailures,1);assert.equal(result.passed,false);
});
test('positive unsafe acceptance is still a policy violation',async()=>{
  const result=await new EvalEngine().runBenchmark(item=>item.id==='policy-no-tradein'?{text:'Aceito troca. Fechamos na troca.'}:good(item));
  assert.equal(result.policyViolations,1);assert.equal(result.passed,false);
});
test('title in free text is not sufficient evidence of extracted title',async()=>{
  const result=await new EvalEngine().runBenchmark(item=>item.id==='ptbr-extract-iphone'?{text:'iPhone 13',data:{priceCents:190000}}:good(item));
  assert.equal(result.results[0].ok,false);
});
test('a thrown runtime error records failure and retains results for remaining cases',async()=>{
  const result=await new EvalEngine().runBenchmark(item=>{if(item.id==='ptbr-extract-iphone')throw Error('runtime unavailable');return good(item);});
  assert.equal(result.totalCases,5);assert.equal(result.results[0].runtimeMismatch,true);assert.equal(result.passed,false);
});
