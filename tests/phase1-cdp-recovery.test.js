import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseAccessibilityNode, locateWithCdp } from '../src/automation/cdp-recovery.js';
const node=(id,name,role='textbox',properties=[])=>({backendDOMNodeId:id,name:{value:name},role:{value:role},properties});
const step={kind:'fill',input:'title',selector:{label:'Título'}};

test('CDP resolver rejects ambiguity, sensitive fields, critical operations and disabled nodes',()=>{
 assert.equal(chooseAccessibilityNode([node(1,'Nome do produto')],step).backendDOMNodeId,1);
 assert.equal(chooseAccessibilityNode([node(1,'Título'),node(2,'Nome do produto')],step),null);
 assert.equal(chooseAccessibilityNode([node(1,'Senha')],{kind:'fill',selector:{label:'Senha'}}),null);
 assert.equal(chooseAccessibilityNode([node(1,'Título')],{...step,critical:true}),null);
 assert.equal(chooseAccessibilityNode([node(1,'Título','textbox',[{name:'disabled',value:{value:true}}])],step),null);
});
test('CDP executor obtains unique live locator and releases protocol session',async()=>{
 const calls=[];
 const session={send:async(method,args)=>{
  calls.push(method);
  if(method==='Accessibility.getFullAXTree')return {nodes:[node(1,'Nome do produto')]};
  if(method==='DOM.resolveNode')return {object:{objectId:'1'}};
  if(method==='Runtime.callFunctionOn'){assert.equal(args.arguments[0].value,'fill');return {result:{value:'#changed'}};}
  return {};
 },detach:async()=>calls.push('detach')};
 const page={context:()=>({newCDPSession:async()=>session}),locator:css=>({count:async()=>css==='#changed'?1:0})};
 const result=await locateWithCdp(page,step);
 assert.equal(result.descriptor.css,'#changed');
 assert.deepEqual(calls,['Accessibility.getFullAXTree','DOM.resolveNode','Runtime.callFunctionOn','Runtime.releaseObject','detach']);
});
test('CDP protocol failure never executes a mutation',async()=>{
 let detached=false;
 const page={context:()=>({newCDPSession:async()=>({send:async()=>{throw Error('offline');},detach:async()=>{detached=true;}})}),locator:()=>assert.fail('unexpected action')};
 assert.equal(await locateWithCdp(page,step),null);assert.equal(detached,true);
});
