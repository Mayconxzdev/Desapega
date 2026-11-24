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
