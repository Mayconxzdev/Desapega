import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {Store} from '../src/store.js';
import {appConfig} from '../src/config.js';
import {createApplication} from '../src/server.js';
import {MarketplaceAdapter} from '../src/platforms/adapters.js';
import {HybridAutomationEngine} from '../src/automation/router.js';
import {getPlatform} from '../src/platforms/registry.js';
import {createMarketplaceAutomationPolicy} from '../src/platforms/automation-policy.js';
import {browserSessionDigest} from '../src/platforms/marketplace-permission-records.js';
import * as security from '../src/security.js';
import {uploadImage} from '../src/uploads.js';

for(const {wizard,background} of [{wizard:false,background:false},{wizard:true,background:false},{wizard:true,background:true}])test('seller message to '+(background?'automatic background':'production')+' queue to two actual Chromium '+(wizard?'category wizards':'simple forms')+', no API and no manually taught skills (intercepted test pages)',async()=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-browser-intake-'));
 let browser,app,store;
 try{
  browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  store=new Store(dataDir);
  const file=path.join(dataDir,'fixture-only-permission.json');
  const config=appConfig({dataDir,port:0,livePublishingEnabled:true,disableBackgroundWorker:!background,disableAutoRestore:true,workerIntervalMs:50,syncInboxIntervalMs:1000,marketplaceAuthorizationFile:file});
  const ops=['publish','uploadPhotos','prepareForm','listListings','verifyOperation','inspectCurrentPage','readInbox','sendMessage','editListing','updateAvailability'];
  fs.mkdirSync(path.join(dataDir,'sessions'),{recursive:true});
  const grants=[],counts={olx:0,facebook:0},transitions={olx:0,facebook:0},sent={olx:[],facebook:[]},prices={olx:190000,facebook:190000},states={olx:'active',facebook:'active'},edits={olx:0,facebook:0},updates={olx:0,facebook:0},adapters=new Map();
  let lateBuyer=false;
  const policy=createMarketplaceAutomationPolicy({config,store});
  for(const id of ['olx','facebook']){
   const statePath=path.join(dataDir,'sessions',id+'.state.enc');
   fs.writeFileSync(statePath,security.encryptSecret(JSON.stringify({cookies:[],origins:[]}),{dataDir,forceFallback:true}));
   const account=store.upsertAccount({platform:id,status:'connected',session:{storageStatePath:statePath}});
   grants.push({platform:id,transport:'browser',accountId:account.id,sessionDigest:browserSessionDigest(dataDir,id),permissionReference:'SYNTHETIC INTERCEPTED TEST ONLY',expiresAt:new Date(Date.now()+3600000).toISOString(),operations:ops});
   const p=getPlatform(id),details=p.publishUrl+'?step=details',listing=id==='facebook'?'https://www.facebook.com/marketplace/item/123456789':'https://www.olx.com.br/d/celular-123456789';
   const thread=id==='facebook'?'https://www.facebook.com/marketplace/t/fixture123':'https://chat.olx.com.br/conversation/fixture123';
   const editor=id==='facebook'?'https://www.facebook.com/marketplace/edit/123456789':'https://www.olx.com.br/editar/123456789';
   const engine=new HybridAutomationEngine({config,store});
   engine.withSession=async(platform,fn)=>{
    const ctx=await browser.newContext(),page=await ctx.newPage();
    try{
     await ctx.route('**/*',r=>{
      const u=r.request().url();let body;
      const cat=selected=>'<label for="cat">Categoria</label><select id="cat" required><option value="">Escolha</option><option value="phone" '+(selected?'selected':'')+'>Celulares</option></select>';
      const form='<label for="a">Título</label><input id="a"><label for="b">Preço</label><input id="b"><label for="c">Descrição</label><textarea id="c"></textarea><label for="d">Fotos</label><input id="d" type="file"><button onclick="location.href='+ "'"+listing+"'"+'">Publicar</button>';
      if(u===p.publishUrl)body=wizard?cat(false)+'<button type="button" onclick="location.href='+ "'"+details+"'"+'">Avançar</button>':form;
      else if(wizard&&u===details){transitions[id]++;body=cat(true)+form;}
      else if(u===listing){counts[id]++;body='<p>Fixture publicada</p>';}
      else if(u===p.inboxUrl)body=counts[id]?'<a href="'+thread+'">Comprador de teste</a>':'<div>Mensagens</div>';
      else if(u===thread+'/fixture-send'&&r.request().method()==='POST'){const text=r.request().postData();sent[id].push(text);return r.fulfill({contentType:'text/plain',body:'ok'});}
      else if(u===thread){body='<a href="'+listing+'">Anúncio</a><div data-message-id="buyer-msg-123" data-sender="buyer">Ainda está disponível?</div>'+(lateBuyer?'<div data-message-id="buyer-msg-456" data-sender="buyer">Posso comprar?</div>':'')+sent[id].map((text,i)=>'<div data-message-id="seller-msg-'+i+'" data-sender="seller">'+text.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</div>').join('')+'<textarea aria-label="Mensagem"></textarea><script>const t=document.querySelector("textarea");t.addEventListener("keydown",async e=>{if(e.key!=="Enter")return;e.preventDefault();const text=t.value;await fetch(location.href+"/fixture-send",{method:"POST",body:text});const node=document.createElement("div");node.dataset.messageId="seller-msg-new";node.dataset.sender="seller";node.innerText=text;document.body.append(node);t.value="";});</script>';}
      else if(u===editor&&r.request().method()==='POST'){const value=new URLSearchParams(r.request().postData()).get('price');prices[id]=Math.round(Number(value)*100);edits[id]++;return r.fulfill({contentType:'text/html',body:'<p>Alteração recebida</p>'});}
      else if(u===editor)body='<form method="POST" action="'+editor+'"><label for="price">Preço</label><input id="price" name="price" type="number" step="0.01" value="'+(prices[id]/100)+'"><button type="submit">Salvar alterações</button></form>';
      else if(u===p.sellingUrl&&r.request().method()==='POST'){const value=new URLSearchParams(r.request().postData()).get('availability');states[id]=value;updates[id]++;return r.fulfill({contentType:'text/html',body:'<p>Disponibilidade recebida</p>'});}
      else if(u===p.sellingUrl)body='<div data-testid="user-menu"></div><a href="/marketplace/you/selling">Meus anúncios</a>'+(counts[id]?'<div data-testid="listing-item" data-status="'+states[id]+'"><a href="'+listing+'"><h2>'+store.listProducts()[0].title+'</h2></a><span>'+new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(prices[id]/100)+'</span><a href="'+editor+'">Editar</a><form method="POST" action="'+p.sellingUrl+'"><input type="hidden" name="availability" value="'+(id==='olx'?'sold':'paused')+'"><button type="submit">'+(id==='olx'?'Marcar como vendido':'Pausar')+'</button></form></div>':'');
      else return r.abort();
      return r.fulfill({contentType:'text/html; charset=utf-8',body});
     });
     return {result:await fn({page})};
    }finally{await ctx.close();}
   };
   adapters.set(id,new MarketplaceAdapter(id,{dataDir,config,store,security,engine,operationAuthorizationPolicy:policy}));
  }
  fs.writeFileSync(file,JSON.stringify({schema:1,grants}));
  store.setSetting('homologation.platforms',{olx:{homologatedOperations:ops},facebook:{homologatedOperations:ops}});
  app=createApplication(config,{store,getAdapter:id=>adapters.get(id)});
  assert.equal(config.disableBackgroundWorker,!background);assert.equal(config.disableAutoRestore,true);
  const wait=async (check,label)=>{const deadline=Date.now()+60000;while(!check()){if(Date.now()>deadline)assert.fail(label+': '+JSON.stringify(store.listJobs()));await new Promise(r=>setTimeout(r,50));}};
  const drain=async(kind,status,count)=>{if(!background)await app.worker.processAll();else await wait(()=>store.listJobs({kind,status}).length>=count,kind+' '+status);};
  const poll=async label=>{const before=Object.fromEntries(['olx','facebook'].map(id=>[id,store.listJobs({platform:id,kind:'sync-inbox',status:'completed'}).length]));if(!background){for(const id of ['olx','facebook'])store.addJob({platform:id,kind:'sync-inbox',idempotencyKey:label+':'+id});await app.worker.processAll();}else await wait(()=>['olx','facebook'].every(id=>store.listJobs({platform:id,kind:'sync-inbox',status:'completed'}).length>before[id]),label);};
  if(background)await app.listen();
  const photo=uploadImage(dataDir,{mime:'image/png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII='});
  const msg={senderKey:'wa:synthetic-seller',messageId:'fixture-browser-intake-1',isFromMe:true,text:'iPhone 13 128GB, bateria 87%, bem conservado. Quero 1900 nele.'+(wizard?' Categoria: Celulares.':''),media:[photo]};
  const received=await app.nlp.handleSellerMessage(msg);assert.equal(received.action,'product_queued');
  assert.equal(store.listSkills().length,0);
  await drain('publish-listing','published',2);
  assert.deepEqual(counts,{olx:1,facebook:1});
  assert.deepEqual(transitions,{olx:wizard?1:0,facebook:wizard?1:0});
  if(wizard){assert.equal(store.getProduct(received.product.id).category,'Celulares');assert.equal(store.getSetting('automation.publish-wizards.v2',[]).filter(x=>x.state==='qualified').length,2);}
  assert.equal(store.listListings({status:'published'}).length,2,JSON.stringify({listings:store.listListings(),jobs:store.listJobs()}));
  assert.equal(store.listJobs({kind:'publish-listing',status:'published'}).length,2);
  await app.nlp.handleSellerMessage(msg);if(!background)await app.worker.processAll();
  assert.deepEqual(counts,{olx:1,facebook:1});
  await poll('inbox');
  await drain('reply-buyer','completed',2);
  assert.ok(store.listJobs({kind:'sync-inbox',status:'completed'}).length>=2,JSON.stringify(store.listJobs({kind:'sync-inbox'})));
  assert.equal(store.listJobs({kind:'reply-buyer',status:'completed'}).length,2,JSON.stringify(store.listJobs({kind:'reply-buyer'})));
  for(const id of ['olx','facebook']){assert.equal(sent[id].length,1);assert.match(sent[id][0],/dispon[ií]vel/i);}
  await poll('inbox-again');assert.equal(sent.olx.length,1);assert.equal(sent.facebook.length,1);
  const edit=await app.nlp.handleSellerMessage({...msg,messageId:'fixture-price',text:'Desapega, muda o preço do iPhone 13 para R$ 1.800.',media:[]});
  assert.equal(edit.action,'price_change_requested',JSON.stringify(edit));assert.equal(edit.changes.filter(c=>c.job).length,2);
  assert.ok(store.listListings().every(l=>l.data.priceCents===190000));
  await drain('edit-listing','completed',2);
  assert.equal(store.listJobs({kind:'edit-listing',status:'completed'}).length,2,JSON.stringify(store.listJobs({kind:'edit-listing'})));
  assert.deepEqual(edits,{olx:1,facebook:1});assert.deepEqual(prices,{olx:180000,facebook:180000});
  assert.ok(store.listListings().every(l=>l.data.priceCents===180000&&l.status==='published'));
  const sale=await app.nlp.handleSellerMessage({...msg,messageId:'fixture-sale',text:'Desapega, vendi o iPhone 13 na OLX.',media:[]});
  assert.equal(sale.action,'sale_confirmed',JSON.stringify(sale));assert.equal(store.getSetting('sales.confirmed-sold.'+received.product.id,false),true);
  assert.ok(store.listListings().every(l=>l.status==='published'));
  await drain('update-listing','completed',2);
  assert.equal(store.listJobs({kind:'update-listing',status:'completed'}).length,2,JSON.stringify(store.listJobs({kind:'update-listing'})));
  assert.deepEqual(updates,{olx:1,facebook:1});assert.deepEqual(states,{olx:'sold',facebook:'paused'});
  assert.deepEqual(Object.fromEntries(store.listListings().map(l=>[l.platform,l.status])),states);
  lateBuyer=true;
  if(background){
   await wait(()=>!store.listJobs({kind:'sync-inbox'}).some(j=>['queued','running'].includes(j.status)),'polling stopped after sale');
   const count=store.listJobs({kind:'sync-inbox'}).length;
   await new Promise(r=>setTimeout(r,2300));assert.equal(store.listJobs({kind:'sync-inbox'}).length,count);
  }else await poll('inbox-after-sale');
  assert.deepEqual(counts,{olx:1,facebook:1});assert.deepEqual(edits,{olx:1,facebook:1});assert.deepEqual(updates,{olx:1,facebook:1});
  assert.equal(sent.olx.length,1);assert.equal(sent.facebook.length,1);
  const team=app.agents.status();
  const countsByRole=Object.fromEntries(team.roles.map(r=>[r.role,r.actions.reduce((n,a)=>n+a.returned,0)]));
  for(const role of ['vendedor','produtor','publicador','negociador','vigia'])assert.ok(countsByRole[role]>0,JSON.stringify(countsByRole));
  if(background){assert.ok(countsByRole.supervisor>0);assert.ok(countsByRole.auditor>0);}
  assert.equal(team.commercialProof,false);
 }finally{if(app)await app.close();else store?.close();await browser?.close();fs.rmSync(dataDir,{recursive:true,force:true});}
});
