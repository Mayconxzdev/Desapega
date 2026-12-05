import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {createApplication} from '../src/server.js';
import {appConfig} from '../src/config.js';

/**
 * Regressão da experiência V1 simplificada: vendedor usa texto/fotos no celular.
 * O frontend não é uma loja/ERP. Nenhum teste faz login ou publica em conta real.
 * A suíte executa navegador real contra backend/SQLite temporários.
 */
async function openApp(browser,baseUrl,{viewport={width:1366,height:768},deviceScaleFactor=1}={}){
  const context=await browser.newContext({viewport,deviceScaleFactor});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(baseUrl,{waitUntil:'domcontentloaded'});
  const dismiss=page.getByRole('button',{name:'Concluir depois'});
  if(await dismiss.isVisible().catch(()=>false))await dismiss.click();
  await page.locator('.app-shell').waitFor({timeout:10000});
  return {page,context,errors};
}
async function nav(page,name){
  await page.locator('nav[aria-label="Navegação principal"]').getByRole('button',{name,exact:true}).click();
}
function noJsErrors(errors){assert.deepEqual(errors,[],'A UI não deve lançar exceções não tratadas.');}

test('Real-UI 8-Persona — Desapega V1 simplificado (3 telas, chat-first, sem publicação fictícia)',async t=>{
  const frontendDist=path.resolve(process.cwd(),'frontend','dist','index.html');
  assert.ok(fs.existsSync(frontendDist),'A aplicação precisa estar compilada para testes reais.');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-persona-v1-'));
  const app=createApplication(appConfig({port:0,dataDir:dir,host:'127.0.0.1',disableBackgroundWorker:true,disableAutoRestore:true}));
  let browser;
  t.after(async()=>{
    await browser?.close().catch(()=>{});
    await app.close().catch(()=>{});
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  await app.listen();
  browser=await chromium.launch({headless:true});
  const baseUrl='http://127.0.0.1:'+app.server.address().port;

  await t.test('Persona 1: assistente A–G deixa a venda real desativada sem contas verificadas',async()=>{
    const context=await browser.newContext({viewport:{width:1366,height:768}});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    try{
      await page.goto(baseUrl,{waitUntil:'domcontentloaded'});
      await page.getByText('Configuração Inicial do Desapega').waitFor();
      for(const step of ['B','C','D','E','F','G']){
        await page.getByRole('button',{name:'Próxima etapa'}).click();
        await page.locator('.wizard-step-pill').nth(step.charCodeAt(0)-65).waitFor();
      }
      const activation=page.getByRole('button',{name:'Ativar publicação e atendimento'});
      assert.equal(await activation.isDisabled(),true);
      await page.getByRole('button',{name:'Ir para o Painel Principal'}).click();
      await page.locator('.app-shell').waitFor();
      noJsErrors(errors);
    }finally{await context.close()}
  });

  await t.test('Persona 5/6: WhatsApp pessoal/dedicado configurável sem executar login real',async()=>{
    const {page,context,errors}=await openApp(browser,baseUrl);
    try{
      await nav(page,'Configurações');
      await page.getByRole('button',{name:/Conectar canal|Gerenciar canal/}).click();
      await page.getByRole('heading',{name:/Etapa E — Vincular WhatsApp/}).waitFor();
      const dedicated=page.getByLabel(/Usar número dedicado para o robô/);
      assert.equal(await dedicated.isChecked(),false);
      await dedicated.check();
      assert.equal(await dedicated.isChecked(),true);
      await page.getByText(/Número vinculado ao Desapega/).waitFor();
      await dedicated.uncheck();
      assert.equal(await dedicated.isChecked(),false);
      await page.getByText(/chat Você/).waitFor();
      noJsErrors(errors);
    }finally{await context.close()}
  });

  await t.test('Persona 7: acompanha três celulares pelo painel, sem formulário de cadastro manual',async()=>{
    const phones=[
      ['iPhone 13 128 GB QA','1900'],
      ['Galaxy S23 256 GB QA','2250'],
      ['Motorola Edge 40 Neo QA','1300'],
    ];
    const created=phones.map(([title,price])=>app.store.addProduct({title,price:Number(price),description:'Aparelho fictício de QA local'}));
    const draft=app.store.saveListingDraft(created[0].id,'olx',{
      title:created[0].title,priceCents:190000,description:'Somente laboratório',photos:[],
    });
    const {page,context,errors}=await openApp(browser,baseUrl);
    try{
      await nav(page,'Anúncios');
      await page.getByText('Seus celulares à venda').waitFor();
      for(const [title] of phones)assert.equal(await page.getByText(title,{exact:true}).count(),1);
      assert.equal(await page.getByText('Rascunho local').count()>=1,true);
      assert.equal(await page.getByRole('button',{name:'Buscar anúncios ativos'}).count(),1);
      const navLabels=await page.locator('nav[aria-label="Navegação principal"] button').allTextContents();
      assert.deepEqual(navLabels,['Início','Anúncios','Configurações']);
      assert.equal(app.store.getListing(draft.id).status,'draft');
      noJsErrors(errors);
    }finally{await context.close()}
  });

  await t.test('Persona 2: não oferece atendimento ativo ou respostas sem contas comerciais autorizadas',async()=>{
    const {page,context,errors}=await openApp(browser,baseUrl);
    try{
      await nav(page,'Início');
      await page.getByRole('heading',{name:'Contas de venda'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Pausar automação'}).count(),0);
      assert.equal(await page.locator('nav').getByRole('button',{name:'Conversas'}).count(),0);
      assert.equal(await page.getByText(/Conclua a configuração/).count()>=1,true);
      noJsErrors(errors);
    }finally{await context.close()}
  });

  await t.test('Persona 3: no notebook fraco, IA é opcional e não instala modelos por padrão',async()=>{
    const {page,context,errors}=await openApp(browser,baseUrl);
    try{
      await nav(page,'Configurações');
      assert.equal(await page.getByRole('region',{name:'Inteligência gratuita na nuvem'}).isVisible(),false);
      await page.getByText('IA na nuvem (opcional)',{exact:true}).click();
      const ai=page.getByRole('region',{name:'Inteligência gratuita na nuvem'});
      await ai.waitFor();
      const provider=ai.getByLabel('Provedor gratuito');
      assert.deepEqual(await provider.locator('option').allTextContents(),['OpenRouter','Cloudflare Workers AI','GroqCloud']);
      await provider.selectOption('groq');
      assert.equal(await ai.getByRole('button',{name:'Guardar chave sem ativar'}).isDisabled(),true);
      await provider.selectOption('cloudflare');
      assert.equal(await ai.getByLabel('ID da conta Cloudflare').isVisible(),true);
      assert.equal(await ai.getByRole('button',{name:'Conectar gratuitamente'}).isDisabled(),true);
      noJsErrors(errors);
    }finally{await context.close()}
  });

  await t.test('Persona 4: diagnósticos avançados não poluem o uso cotidiano',async()=>{
    const {page,context,errors}=await openApp(browser,baseUrl);
    try{
      await nav(page,'Configurações');
      assert.equal(await page.locator('nav').getByRole('button',{name:'Ferramentas avançadas'}).count(),0);
      await page.getByText('Suporte e manutenção',{exact:true}).click();
      await page.getByText('Diagnóstico e ferramentas avançadas',{exact:true}).click();
      await page.getByText(/Registro de Modelos \(ModelRegistry\)/).waitFor();
      await page.getByText('Capacidades por Plataforma e Operação').waitFor();
      noJsErrors(errors);
    }finally{await context.close()}
  });

  await t.test('Persona 8: backup é criado no banco de teste e não expõe undefined',async()=>{
    const {page,context,errors}=await openApp(browser,baseUrl);
    try{
      await nav(page,'Configurações');
      await page.getByText('Suporte e manutenção',{exact:true}).click();
      await page.getByText('Backups e restauração',{exact:true}).click();
      await page.getByRole('button',{name:'Criar backup agora'}).click();
      await page.getByText('Backup criado.',{exact:true}).waitFor({timeout:10000});
      const details=page.locator('details').filter({hasText:'Backups e restauração'}).last();
      assert.doesNotMatch(await details.innerText(),/\bundefined\b/);
      noJsErrors(errors);
    }finally{await context.close()}
  });

  await t.test('Responsividade: três telas em quatro resoluções com foco acessível',async()=>{
    const viewports=[
      {width:1366,height:768,deviceScaleFactor:1},
      {width:1920,height:1080,deviceScaleFactor:1},
      {width:1093,height:614,deviceScaleFactor:1.25},
      {width:911,height:512,deviceScaleFactor:1.5},
    ];
    for(const viewport of viewports){
      const {page,context,errors}=await openApp(browser,baseUrl,{viewport:{width:viewport.width,height:viewport.height},deviceScaleFactor:viewport.deviceScaleFactor});
      try{
        for(const title of ['Início','Anúncios','Configurações']){
          await nav(page,title);
          const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
          assert.ok(overflow<=2, 'Overflow na aba '+title+' no viewport '+viewport.width+'x'+viewport.height+': '+overflow+'px');
        }
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        const focused=await page.evaluate(()=>document.activeElement?.tagName);
        assert.ok(['BUTTON','INPUT','SELECT','A','TEXTAREA','SUMMARY'].includes(focused));
        noJsErrors(errors);
      }finally{await context.close()}
    }
  });

  await t.test('Contingência: pacote manual não publica anúncio sem confirmação externa',async()=>{
    const product=app.store.addProduct({title:'Celular QA contingência',price:1234.56,description:'Somente teste isolado'});
    const listing=app.store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:123456,description:product.description,photos:[]});
    const {page,context,errors}=await openApp(browser,baseUrl);
    try{
      await nav(page,'Anúncios');
      const group=page.locator('.listing-group').filter({hasText:'Celular QA contingência'});
      await group.locator('summary').click();
      await group.getByRole('button',{name:'Preparar publicação'}).click();
      const packagePanel=page.getByRole('region',{name:/Pacote de publicação assistida/});
      await packagePanel.waitFor();
      assert.equal(await packagePanel.locator('textarea').last().inputValue(),'https://www.olx.com.br/anunciar');
      assert.equal(app.store.getListing(listing.id).externalUrl,null);
      assert.equal(app.store.getListing(listing.id).status,'draft');
      await packagePanel.getByRole('button',{name:'Fechar pacote'}).click();
      noJsErrors(errors);
    }finally{await context.close()}
  });
});
