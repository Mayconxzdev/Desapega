import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApplication } from '../../src/server.js';
import { appConfig } from '../../src/config.js';
import { AiRouter } from '../../src/ai/router.js';
import { Store } from '../../src/store.js';
import { OpenRouterOAuth } from '../../src/ai/openrouter-oauth.js';
import { providerHealth, providerKey, PROVIDER_CONNECT } from '../../src/ai/provider-connect.js';

test('paste only accepts one complete OpenRouter credential',()=>{
  const key='sk-or-v1-'+ 'x'.repeat(32);
  assert.equal(providerKey(' '+key+'\n'),key);
  assert.equal(providerKey('Minha chave: '+key),null);
  assert.equal(providerKey(key+'\n'+key),null);
  assert.equal(providerKey('sk-other-'+ 'x'.repeat(32)),null);
  assert.equal(PROVIDER_CONNECT.test,'/api/ai/free-cloud/test');
});

test('the connection field sends a pasted key only after consent',async t=>{
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-provider-'));
  const app=createApplication({...appConfig({dataDir,port:0,host:'127.0.0.1'}),
    disableBackgroundWorker:true,disableAutoRestore:true,livenessProbes:false});
  let browser;
  t.after(async()=>{
    try{await browser?.close();await app.close();}
    finally{fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3});}
  });
  const key='sk-or-v1-'+ 'x'.repeat(32);
  let inspections=0;
  app.aiRouter.freeCloud.fetcher=async(url,request)=>{
    inspections++;
    assert.equal(url,'https://openrouter.ai/api/v1/key');
    assert.equal(request.headers.Authorization,'Bearer '+key);
    return {ok:true,json:async()=>({data:{is_free_tier:true,free_model_daily_requests:{remaining:5}}})};
  };
  await app.listen();
  browser=await chromium.launch();
  const page=await browser.newPage();
  const status=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/ai/status'&&r.ok());
  await page.goto('http://127.0.0.1:'+app.config.port);
  const later=page.getByRole('button',{name:'Concluir depois'});
  if(await later.isVisible())await later.click();
  await page.getByRole('button',{name:'Configurações',exact:true}).click();
  await status;
  // A interface simplificada mantém IA opcional recolhida até o usuário solicitá-la.
  await page.getByText('IA na nuvem (opcional)',{exact:true}).click();
  const section=page.getByRole('region',{name:'Inteligência gratuita na nuvem'});
  const providerSelect=section.getByLabel('Provedor gratuito');
  assert.deepEqual(await providerSelect.locator('option').allTextContents(),['OpenRouter','Cloudflare Workers AI','GroqCloud']);
  await providerSelect.selectOption('cloudflare');
  assert.equal(await section.getByLabel('ID da conta Cloudflare').isVisible(),true);
  assert.equal(await section.getByRole('button',{name:'Conectar gratuitamente'}).isDisabled(),true);
  await providerSelect.selectOption('groq');
  assert.equal(await section.getByText('chave cifrada neste computador',{exact:false}).isVisible(),true);
  assert.equal(await section.getByRole('button',{name:'Guardar chave sem ativar'}).isDisabled(),true);
  await providerSelect.selectOption('openrouter');
  const input=section.getByLabel('Chave de conexão');
  const paste=value=>input.evaluate((field,text)=>{
    const clipboardData=new DataTransfer();
    clipboardData.setData('text/plain',text);
    field.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  },value);
  await paste(key);
  assert.equal(inspections,0);
  await section.getByRole('checkbox').check();
  await paste('texto '+key);
  assert.equal(inspections,0);
  await paste(key);
  await section.getByText('Plano gratuito verificado',{exact:false}).waitFor();
  assert.equal(inspections,1);
  assert.equal(await input.inputValue(),'');
});

test('five consecutive failures disable cloud until the retry time',()=>{
  assert.deepEqual(providerHealth({failures:4},10),{failures:4,disabled:false,retryAt:null});
  assert.deepEqual(providerHealth({failures:5,retryAt:12},10),{failures:5,disabled:true,retryAt:12});
  assert.deepEqual(providerHealth({failures:5,retryAt:12},12),{failures:4,disabled:false,retryAt:null});
});

test('revoking consent cancels a connection while provider verification is pending',async t=>{
  const store=new Store(null,{memory:true});
  t.after(()=>store.close());
  const router=new AiRouter({store});
  let complete;
  router.freeCloud.fetcher=()=>new Promise(resolve=>{complete=resolve;});
  const connecting=router.connectFreeCloud('sk-or-v1-'+ 'x'.repeat(32));
  await router.disconnectFreeCloud();
  complete({ok:true,json:async()=>({data:{is_free_tier:true,free_model_daily_requests:{remaining:5}}})});
  assert.deepEqual(await connecting,{state:'unavailable'});
  assert.equal(router.freeCloud.status().configured,false);
  assert.notEqual(store.getSetting('ai.config',{}).cloudOptIn,true);
});

test('PKCE protects the callback state and denial via a fresh private loopback path',async t=>{
  let ran=0;
  const o=new OpenRouterOAuth({connect:async()=>({state:'eligible'}),fetcher:async()=>{
    ran++;
    return {ok:true,json:async()=>({key:'fixture-key'})};
  }});
  t.after(()=>o.cancel());
  const auth=new URL((await o.start()).authorizationUrl);
  const callback=new URL(auth.searchParams.get('callback_url'));
  assert.equal(callback.hostname,'127.0.0.1');
  assert.ok(Number(callback.port)>0);
  assert.match(callback.pathname,/^\/api\/ai\/oauth\/callback\/[A-Za-z0-9_-]{43}$/);
  assert.equal(callback.searchParams.has('callback_nonce'),false);
  assert.equal(callback.searchParams.has('state'),false);
  assert.equal(auth.searchParams.get('key_label'),'Desapega');
  assert.equal(auth.searchParams.has('limit'),false);
  assert.equal(auth.searchParams.get('expiration'),'never');
  const invalid=new URL(callback);
  invalid.pathname='/api/ai/oauth/callback/invalid';
  invalid.searchParams.set('error','access_denied');
  assert.equal((await fetch(invalid)).status,404);
  assert.equal(o.status().state,'awaiting');
  callback.searchParams.append('code','fixture-code');
  callback.searchParams.append('state',auth.searchParams.get('state'));
  assert.equal((await fetch(callback)).status,200);
  for(let i=0;i<50&&o.status().state==='exchanging';i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(o.status().state,'eligible');
  assert.equal(ran,1);
});
