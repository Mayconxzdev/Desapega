import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {updateVerifiedAvailability,inspectVerifiedAvailability} from '../../src/platforms/availability-runtime.js';
import {getPlatform} from '../../src/platforms/registry.js';
const title='Galaxy S23 128GB',priceCents=180000;
for(const platform of ['olx','facebook']){
 test(platform+': publish existing identified draft once and verify same ID after fresh GET',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  try{
   const page=await browser.newPage(),seller=getPlatform(platform).sellingUrl;
   const target=platform==='facebook'?'https://www.facebook.com/marketplace/item/123456789':'https://www.olx.com.br/d/celular-123456789';
   const other=platform==='facebook'?'https://www.facebook.com/marketplace/item/987654321':'https://www.olx.com.br/d/outro-987654321';
   let state='draft',commitCount=0;const actions=[];
   const card=(id,url,status,label,button)=>'<div id="'+id+'" data-ad-id="'+id+'" data-status="'+status+'"><a href="'+url+'"><h2>'+label+'</h2></a><span>R$ 1.800,00</span><button onclick="const req=new XMLHttpRequest();req.open(\'POST\',\'/fixture-promote/'+id+'\',false);req.send()">'+button+'</button></div>';
   await page.route('**/*',async route=>{
    const u=route.request().url();
    if(u===seller)return route.fulfill({contentType:'text/html; charset=utf-8',body:card('target',target,state,title,'Publicar')+card('other',other,'draft',title,'Publicar')});
    if(u.includes('/fixture-promote/')){const id=u.split('/').at(-1);actions.push(id);if(id==='target')state='active';return route.fulfill({body:'ok'});}
    return route.abort();
   });
   await page.goto(seller);
   const first=await updateVerifiedAvailability({page,platform,listingUrl:target,listingId:'local-1',availability:'active',expectedTitle:title,expectedPriceCents:priceCents,beforeCommit:async()=>{
    assert.equal(commitCount++,0);assert.deepEqual(actions,[]);
   }});
   assert.equal(first.verified,true,JSON.stringify(first));assert.equal(first.listingId,'local-1');
   assert.deepEqual(actions,['target']);assert.equal(commitCount,1);
   const second=await updateVerifiedAvailability({page,platform,listingUrl:target,listingId:'local-1',availability:'active',expectedTitle:title,expectedPriceCents:priceCents,beforeCommit:()=>assert.fail('duplicate external effect')});
   assert.equal(second.deduplicated,true);assert.deepEqual(actions,['target']);
   assert.equal((await inspectVerifiedAvailability({page,platform,listingUrl:target,availability:'active'})).verified,true);
   await page.close();
  }finally{await browser.close();}
 });
 test(platform+': reject unmatched draft data and precommit drift without publishing',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  try{
   const page=await browser.newPage(),seller=getPlatform(platform).sellingUrl;
   const target=platform==='facebook'?'https://www.facebook.com/marketplace/item/123456789':'https://www.olx.com.br/d/celular-123456789';
   const actions=[];let changed=false;
   await page.route('**/*',async route=>{
    const u=route.request().url();
    if(u===seller)return route.fulfill({contentType:'text/html; charset=utf-8',
      body:'<div id="target" data-ad-id="target" data-status="draft"><a href="'+target+'"><h2>'+title+'</h2></a><span>R$ 1.800,00</span><button onclick="fetch(\'/fixture-promote\')">Publicar</button></div>'});
    if(u.includes('/fixture-promote')){actions.push('target');return route.fulfill({body:'ok'});}
    return route.abort();
   });
   await page.goto(seller);
   const wrong=await updateVerifiedAvailability({page,platform,listingUrl:target,listingId:'local-1',availability:'active',expectedTitle:title,expectedPriceCents:170000,beforeCommit:()=>assert.fail('commit should be blocked')});
   assert.equal(wrong.verified,false);assert.deepEqual(actions,[]);
   const drift=await updateVerifiedAvailability({page,platform,listingUrl:target,listingId:'local-1',availability:'active',expectedTitle:title,expectedPriceCents:180000,beforeCommit:async()=>{
    changed=true;await page.locator('#target span').evaluate(el=>el.textContent='R$ 1.200,00');
   }});
   assert.equal(changed,true);assert.equal(drift.verified,false);assert.equal(drift.status,'awaiting_verification');assert.deepEqual(actions,[]);
   await page.close();
  }finally{await browser.close();}
 });
}
