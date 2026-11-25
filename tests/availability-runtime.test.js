import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {updateVerifiedAvailability,inspectVerifiedAvailability} from '../src/platforms/availability-runtime.js';
import {getPlatform} from '../src/platforms/registry.js';
test('disponibilidade só atualiza após recarregar e confirmar anúncio exato nas duas plataformas',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
 for(const platform of ['olx','facebook']){
 const page=await browser.newPage();
 const url=getPlatform(platform).sellingUrl;
 const listing=platform==='olx'?'https://www.olx.com.br/d/celular-123456789':'https://www.facebook.com/marketplace/item/123456789';
 let state='active',ledger=0;
 await page.route('**/*',async route=>{
  if(route.request().url()===url){
   await route.fulfill({contentType:'text/html; charset=utf-8',body:'<div data-ad-id="ad1" data-status="'+state+'"><a href="'+listing+'">Celular</a><button onclick="fetch(\'/fixture-update\')">Marcar como vendido</button></div>'});
  }else if(route.request().url().endsWith('/fixture-update')){state='sold';await route.fulfill({body:'ok'});}
  else await route.abort();
 });
 await page.goto(url);
 // Ensure the synthetic mutation is observable before reload.
 await page.evaluate(()=>{document.querySelector('button').onclick=()=>{const r=new XMLHttpRequest();r.open('GET','/fixture-update',false);r.send();};});
 const r=await updateVerifiedAvailability({page,platform,listingUrl:listing,listingId:'local1',availability:'sold',beforeCommit:()=>ledger++});
 assert.equal(r.verified,true);assert.equal(ledger,1);
 const again=await updateVerifiedAvailability({page,platform,listingUrl:listing,listingId:'local1',availability:'sold',beforeCommit:()=>ledger++});
 assert.equal(again.deduplicated,true);assert.equal(ledger,1);
 assert.equal((await inspectVerifiedAvailability({page,platform,listingUrl:listing,availability:'sold'})).verified,true);
 assert.equal((await inspectVerifiedAvailability({page,platform,listingUrl:listing,availability:'active'})).verified,false);
 await page.close();
 }
 }finally{await browser.close();}
});

test('mudança de ordem ou remoção após beforeCommit nunca modifica o outro anúncio',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
 for(const platform of ['olx','facebook'])for(const mode of ['reorder','remove']){
 const page=await browser.newPage(),url=getPlatform(platform).sellingUrl;
 const target=platform==='olx'?'https://www.olx.com.br/d/target-123456789':'https://www.facebook.com/marketplace/item/123456789';
 const other=platform==='olx'?'https://www.olx.com.br/d/other-987654321':'https://www.facebook.com/marketplace/item/987654321';
 const effects=[];let state='active';
 const card=(id,href,status)=>'<div id="'+id+'" data-ad-id="'+id+'" data-status="'+status+'"><a href="'+href+'">'+id+'</a><button onclick="const r=new XMLHttpRequest();r.open(\'POST\',\'/fixture-mutate/'+id+'\',false);r.send()">Marcar como vendido</button></div>';
 await page.route('**/*',async r=>{
   const u=r.request().url();
   if(u===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:card('target',target,state)+card('other',other,'active')});
   if(u.endsWith('/fixture-mutate/target')||u.endsWith('/fixture-mutate/other')){const id=u.split('/').at(-1);effects.push(id);if(id==='target')state='sold';return r.fulfill({body:'ok'});}
   return r.abort();
 });
 await page.goto(url);
 const result=await updateVerifiedAvailability({page,platform,listingUrl:target,listingId:'local1',availability:'sold',beforeCommit:async()=>{
   await page.evaluate(mode=>{const target=document.getElementById('target');if(mode==='remove')target.remove();else document.body.append(target);},mode);
 }});
 assert.ok(!effects.includes('other'),platform+' '+mode+' '+JSON.stringify(effects));
 if(mode==='remove'){assert.equal(result.verified,false);assert.deepEqual(effects,[]);}else{assert.equal(result.verified,true);assert.deepEqual(effects,['target']);}
 await page.close();
 }
 }finally{await browser.close();}
});
