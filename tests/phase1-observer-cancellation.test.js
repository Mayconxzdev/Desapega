import test from 'node:test';
import assert from 'node:assert/strict';
import {locateWithCdp} from '../src/automation/cdp-recovery.js';
import {locateWithTestingLibrary} from '../src/automation/semantic-library.js';
const step={kind:'fill',input:'title'};
test('cancelled CDP observation detaches only its own session even if the protocol command never settles',async()=>{
 let attached=0,detached=0,sent=0;
 const ac=new AbortController();
 const session={send:async()=>{sent++;return new Promise(()=>{});},detach:async()=>{detached++;}};
 const page={context:()=>({newCDPSession:async()=>{attached++;return session;}})};
 const result=locateWithCdp(page,step,{signal:ac.signal});
 await new Promise(r=>setTimeout(r,20));ac.abort();
 const out=await Promise.race([result,new Promise((_,reject)=>setTimeout(()=>reject(Error('Cancellation did not settle')),200))]);
 assert.equal(out,null);assert.equal(attached,1);assert.equal(detached,1);assert.equal(sent,1);
});
test('pre-aborted read-only specialists do not open a protocol session or evaluate the DOM',async()=>{
 const ac=new AbortController();ac.abort();
 let calls=0;
 const page={url:()=> 'https://www.olx.com.br/d/anunciar',context:()=>{calls++;throw Error('must not attach');},evaluate:()=>{calls++;throw Error('must not evaluate');}};
 assert.equal(await locateWithCdp(page,step,{signal:ac.signal}),null);
 assert.equal(await locateWithTestingLibrary(page,step,'olx',{signal:ac.signal}),null);
 assert.equal(calls,0);
});
test('late CDP attach after cancellation is disposed without reading the tree',async()=>{
 const ac=new AbortController();let release,detached=0,sent=0;
 const page={context:()=>({newCDPSession:()=>new Promise(r=>{release=r;})})};
 const pending=locateWithCdp(page,step,{signal:ac.signal});
 ac.abort();release({send:()=>{sent++;throw Error('must not send');},detach:async()=>{detached++;}});
 assert.equal(await pending,null);assert.equal(detached,1);assert.equal(sent,0);
});
