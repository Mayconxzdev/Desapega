import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('Windows browser onboarding UI selects browsers, registers host, opens trusted pages without marketplace writes',async t=>{
  assert.ok(fs.existsSync(path.resolve('frontend/dist/index.html')),'Build frontend before UI test');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-companion-ui-'));
  const app=createApplication(appConfig({dataDir:dir,port:0,host:'127.0.0.1',disableBackgroundWorker:true,disableAutoRestore:true}));
  let browser;
  t.after(async()=>{await browser?.close().catch(()=>{});await app.close().catch(()=>{});fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})});
  await app.listen();
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const chosen=[];const opened=[];
  const makeState=()=>({
    expectedExtensionId:'mmgfcmjffmmedlccbcbjgakpmlgljdmh',
    extensionDir:'C:\\Program Files\\Desapega\\extensions\\desapega-companion',
    extensionVersion:'0.2.1',
    detectedBrowsers:[{id:'brave',label:'Brave'},{id:'chrome',label:'Google Chrome'}],
    choices:chosen.length?chosen.at(-1):{olx:null,facebook:null,autoOpen:false},
    browserRegistration:{brave:chosen.length>0,chrome:chosen.length>0},
    installationRequiresApproval:true,
  });
  await page.route('**/api/extension/setup',async route=>{
    const request=route.request();
    if(request.method()==='GET')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(makeState())});
    const body=JSON.parse(request.postData());
    chosen.push(body);
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({selected:body,expectedExtensionId:makeState().expectedExtensionId,registration:[{browser:'brave',registered:true},{browser:'chrome',registered:true}],installationRequiresApproval:true})});
  });
  let legacyClient=false;
  await page.route('**/api/extension/status',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({connected:true,
    activeClients:[{extensionId:'mmgfcmjffmmedlccbcbjgakpmlgljdmh',marketplaceTabs:[{url:'https://www.olx.com.br/'}]},
      {extensionId:legacyClient?'bbmojjknpiacfmedgggffoeiokdilbpn':'mmgfcmjffmmedlccbcbjgakpmlgljdmh',marketplaceTabs:[{url:'https://www.facebook.com/marketplace/'}]}],
    nativeMessagingRegistrations:[]})}));
  await page.route('**/api/extension/probe',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({commercialProof:false,checks:[{platform:'olx',state:'page_observable',fieldCount:2},{platform:'facebook',state:'not_reachable',fieldCount:null}]})}));
  await page.route('**/api/extension/open-browser',route=>{
    opened.push(JSON.parse(route.request().postData()));
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({launched:true})});
  });
  await page.goto('http://127.0.0.1:'+app.server.address().port);
  const later=page.getByRole('button',{name:'Concluir depois'});
  if(await later.isVisible())await later.click();
  await page.locator('nav[aria-label="Navegação principal"]').getByRole('button',{name:'Configurações'}).click();
  const setup=page.getByRole('region',{name:'Preparação automática dos navegadores'});
  await setup.getByLabel('Onde uso a OLX?').waitFor();
  assert.equal(await setup.getByLabel('Onde uso a OLX?').inputValue(),'','Não escolher navegador sem o titular informar onde está logado.');
  assert.equal(await setup.getByRole('button',{name:'Preparar e salvar meus navegadores'}).isDisabled(),true);
  await setup.getByLabel('Onde uso a OLX?').selectOption('brave');
  await setup.getByLabel('Onde uso o Facebook?').selectOption('chrome');
  await setup.getByLabel('Abrir automaticamente minhas páginas de venda',{exact:false}).check();
  await setup.getByRole('button',{name:'Preparar e salvar meus navegadores'}).click();
  await setup.getByRole('button',{name:'Instalar Companion no Brave'}).waitFor();
  assert.equal(chosen.length,1);
  assert.deepEqual({olx:chosen[0].olx,facebook:chosen[0].facebook,autoOpen:chosen[0].autoOpen,confirm:chosen[0].confirm},
    {olx:'brave',facebook:'chrome',autoOpen:true,confirm:true});
  await setup.getByRole('button',{name:'Instalar Companion no Brave'}).click();
  await setup.getByRole('button',{name:'Abrir OLX e Facebook escolhidos'}).click();
  assert.deepEqual(opened.map(x=>[x.browser,x.kind]),[['brave','extensions'],['brave','olx'],['chrome','facebook']]);
  assert.ok(opened.every(x=>x.confirm===true));
  assert.equal(await setup.getByRole('alert').count(),0,'Brave + Chrome com a mesma extensão são duas pontes válidas.');
  await setup.getByRole('button',{name:'Testar acesso OLX e Facebook (somente leitura)'}).click();
  await setup.getByText('Extensão leu 2 campos',{exact:false}).waitFor();
  await setup.getByText('A aba ainda não respondeu ao teste',{exact:false}).waitFor();
  legacyClient=true;
  await setup.getByRole('button',{name:'Verificar conexão'}).click();
  await setup.getByText('Há uma extensão antiga',{exact:false}).waitFor();
  assert.deepEqual(errors,[]);
});
