import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {chromium} from 'playwright';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('interface mínima abre etapa da conta solicitada sem refazer todo o assistente',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-home-wizard-'));
  const app=createApplication(appConfig({dataDir:dir,port:0,disableBackgroundWorker:true,disableAutoRestore:true}));
  let browser;
  t.after(async()=>{
    await browser?.close();
    await app.close();
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  await app.listen();
  browser=await chromium.launch();
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+app.server.address().port);
  const later=page.getByRole('button',{name:'Concluir depois'});
  if(await later.isVisible())await later.click();
  const nav=page.locator('nav[aria-label="Navegação principal"]');
  assert.deepEqual(await nav.locator('button').allTextContents(),['Início','Anúncios','Configurações']);
  await nav.getByRole('button',{name:'Configurações'}).click();
  const connections=page.getByRole('heading',{name:'Conexões'});
  assert.equal(await connections.isVisible(),true);
  await page.getByRole('button',{name:'Conectar OLX',exact:true}).click();
  const olx=page.getByText('Etapa C — Conectar minha OLX',{exact:false});
  assert.equal(await olx.isVisible(),true);
});
