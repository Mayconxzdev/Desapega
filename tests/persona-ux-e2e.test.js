import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApplication } from '../src/server.js';
import { appConfig } from '../src/config.js';

/**
 * Lança navegador Chromium real em modo headless usando Chrome/Edge do sistema
 * ou Chromium gerenciado pelo Playwright.
 */
async function launchHeadlessBrowser() {
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
    } catch {
      // tenta próximo canal
    }
  }
  throw new Error('Nenhum navegador Chromium (chrome/msedge/playwright) disponível para E2E.');
}

/**
 * Inicializa o servidor real do Desapega em porta efêmera com dataDir isolado.
 */
async function bootIsolatedApp() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-persona-e2e-'));
  const cfg = {
    ...appConfig({ dataDir, port: 0, host: '127.0.0.1' }),
    disableBackgroundWorker: true,
    disableAutoRestore: true,
  };
  const app = createApplication(cfg);
  await app.listen();
  const baseUrl = `http://${app.config.host}:${app.config.port}`;
  return { app, baseUrl, dataDir };
}

/**
 * Coleta erros de console, pageerrors e respostas HTTP >= 400 na página.
 */
function attachErrorCollectors(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const httpErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err.message || err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && res.url().includes('/api/')) {
      httpErrors.push({ status: res.status(), url: res.url() });
    }
  });
  return { pageErrors, consoleErrors, httpErrors };
}

/**
 * Verifica ausência de overflow horizontal indesejado no viewport atual.
 */
async function checkHorizontalOverflow(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
}

/**
 * Conclui o SetupWizard clicando em "Concluir depois" se ele estiver visível.
 */
async function dismissWizardIfOpen(page) {
  const btn = page.getByRole('button', { name: 'Concluir depois' });
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.locator('.app-shell').waitFor({ state: 'visible', timeout: 8000 });
  }
}

test('Real-UI 8-Persona Playwright QA Suite (Desapega Hybrid 2.0)', async (t) => {
  const frontendDist = path.resolve(process.cwd(), 'frontend', 'dist', 'index.html');
  assert.ok(fs.existsSync(frontendDist), 'frontend/dist/index.html precisa existir para o teste E2E real.');

  const browser = await launchHeadlessBrowser();
  const { app, baseUrl, dataDir } = await bootIsolatedApp();

  t.after(async () => {
    await browser.close().catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  // =========================================================================
  // 1. PERSONA 1 — VENDEDOR INICIANTE (First-run Wizard Etapas A–G)
  // =========================================================================
  await t.test('Persona 1 (Vendedor iniciante): percorre Wizard A–G, confirma regras e acessa painel', async () => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const { pageErrors } = attachErrorCollectors(page);

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.getByText('Configuração Inicial do Desapega').waitFor({ state: 'visible', timeout: 10000 });

      // Etapa A — Diagnóstico
      await page.getByRole('heading', { name: /Etapa A — Diagnóstico Automático/i }).waitFor({ state: 'visible' });
      const stepAText = await page.locator('.wizard-body').innerText();
      assert.match(stepAText, /Hardware e Sistema/i);
      assert.doesNotMatch(stepAText, /ERR_NAME_NOT_RESOLVED|session_expired|not_connected|awaiting_verification/);

      // Avança para Etapa B — Preparação
      await page.getByRole('button', { name: 'Próxima etapa' }).click();
      await page.getByRole('heading', { name: /Etapa B — Preparação do Ambiente/i }).waitFor({ state: 'visible' });

      // Avança para Etapa C — OLX e testa "Ignorar por enquanto"
      await page.getByRole('button', { name: 'Próxima etapa' }).click();
      await page.getByRole('heading', { name: /Etapa C — Conectar minha OLX/i }).waitFor({ state: 'visible' });
      await page.route('**/api/accounts/connect/olx', route => route.fulfill({
        json: {
          connected: false,
          status: 'assisted_required',
          message: 'O provedor de login recusou esta sessão.',
          result: { blocked: true, reasonCode: 'identity_provider_rejected' },
          browserInventory: {
            browsers: [{ id: 'chromium', label: 'Chromium', official: true, detectedOnDisk: true }],
            canProvisionChromium: true,
          },
        },
      }));
      await page.getByRole('button', { name: 'Conectar minha OLX' }).click();
      await page.getByRole('button', { name: 'Conectar após resolver o acesso' }).waitFor();
      assert.match(await page.locator('.wizard-body').innerText(), /Acesso bloqueado/);
      assert.equal(await page.getByRole('button', { name: /Tentar com|Baixar e preparar Chromium/ }).count(), 0);
      await page.getByRole('button', { name: 'Ignorar por enquanto' }).click();
      await page.getByText(/OLX marcado como ignorado/i).waitFor({ state: 'visible' });
      // Pill da etapa C deve ficar 'skipped', NUNCA 'done' verde
      const pillCClass = await page.locator('.wizard-step-pill').nth(2).getAttribute('class');
      assert.doesNotMatch(pillCClass || '', /\bdone\b/, 'Etapa ignorada não pode ficar marcada como concluída (done).');

      // Avança para Etapa D — Facebook
      await page.getByRole('button', { name: 'Próxima etapa' }).click();
      await page.getByRole('heading', { name: /Etapa D — Conectar meu Facebook Marketplace/i }).waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Ignorar por enquanto' }).click();

      // Avança para Etapa E — WhatsApp
      await page.getByRole('button', { name: 'Próxima etapa' }).click();
      await page.getByRole('heading', { name: /Etapa E — Vincular WhatsApp/i }).waitFor({ state: 'visible' });
      assert.match(await page.locator('.wizard-body').innerText(), /Desapega, testar conexão/);

      // Avança para Etapa F — Regras Comerciais
      await page.getByRole('button', { name: 'Próxima etapa' }).click();
      await page.getByRole('heading', { name: /Etapa F — Regras Comerciais e Segurança/i }).waitFor({ state: 'visible' });
      await page.getByPlaceholder(/Shopping Eldorado/i).fill('Shopping Morumbi');
      await page.getByRole('button', { name: /Confirmar regras comerciais/i }).click();
      await page.getByText(/Regras comerciais confirmadas/i).waitFor({ state: 'visible' });

      // Avança para Etapa G — Diagnóstico Final e conclui
      await page.getByRole('button', { name: 'Próxima etapa' }).click();
      await page.getByRole('heading', { name: /Etapa G — Diagnóstico Final/i }).waitFor({ state: 'visible' });
      const stepGText = await page.locator('.wizard-body').innerText();
      assert.match(stepGText, /OLX:\s*Ignorada/i);
      assert.match(stepGText, /FB:\s*Ignorado/i);
      // No account or owner consent: never accidentally activate real selling.
      const activation=page.getByRole('button',{name:'Ativar publicação e atendimento'});
      assert.equal(await activation.isDisabled(),true);
      assert.equal(await page.getByLabel(/Sou titular das contas conectadas/).isChecked(),false);
      assert.match(stepGText,/Último passo: autorizar a operação comercial/);

      await page.getByRole('button', { name: 'Ir para o Painel Principal' }).click();
      await page.locator('.app-shell').waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(pageErrors.length, 0, `Erros JS não capturados no Wizard: ${pageErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // 2. PERSONA 5 & 6 — WHATSAPP PESSOAL ("Você") vs NÚMERO DEDICADO
  // =========================================================================
  await t.test('Personas 5 e 6 (WhatsApp pessoal vs número dedicado): alternância de modo e validação', async () => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const { pageErrors } = attachErrorCollectors(page);

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Assistente inicial' }).click();
      await page.locator('.wizard-step-pill').nth(4).click(); // Etapa E
      await page.getByRole('heading', { name: /Etapa E — Vincular WhatsApp/i }).waitFor({ state: 'visible' });

      const dedicatedCheckbox = page.getByLabel(/Usar número dedicado para o robô/i);
      assert.equal(await dedicatedCheckbox.isChecked(), false, 'Modo pessoal recomendado deve iniciar ativo.');
      await dedicatedCheckbox.check();
      assert.equal(await dedicatedCheckbox.isChecked(), true);
      await page.getByText('Número vinculado ao Desapega (robô)').waitFor({ state: 'visible' });

      // Persona 6: validação ao tentar parear sem número
      await page.getByRole('button', { name: 'Parear por código' }).click();
      await page.getByText(/Informe o número do WhatsApp com DDI e DDD/i).waitFor({ state: 'visible' });

      // Preenche números no modo dedicado
      await page.getByPlaceholder('5511988888888').fill('5511988887777');
      await page.getByPlaceholder('5511999999999').fill('5511999996666');

      // Persona 5: alterna para WhatsApp pessoal (mesmo número / chat "Você")
      await dedicatedCheckbox.uncheck();
      assert.equal(await dedicatedCheckbox.isChecked(), false);
      assert.equal(await page.getByText('Número vinculado ao Desapega (robô)').isVisible(), false);
      await page.getByText(/envie no chat Você começando com Desapega,/i).waitFor({ state: 'visible' });

      assert.equal(pageErrors.length, 0, `Erros JS nas Personas 5/6: ${pageErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // 3. PERSONA 7 — VÁRIOS CELULARES (Cadastro UI, Anúncios, Conversas, Aprovações)
  // =========================================================================
  await t.test('Persona 7 (Vários celulares): cadastra 3 celulares via UI e prepara anúncios', async () => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const { pageErrors } = attachErrorCollectors(page);

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await dismissWizardIfOpen(page);

      await page.getByRole('button', { name: 'Produtos' }).click();
      await page.getByText('Cadastrar celular').waitFor({ state: 'visible' });

      const phones = [
        { title: 'iPhone 13 128GB Azul Impecável', price: '2800', minPrice: '2600', storage: '128 GB', battery: '89%', city: 'São Paulo', neighborhood: 'Pinheiros' },
        { title: 'Samsung Galaxy S23 256GB Preto', price: '2400', minPrice: '2200', storage: '256 GB', battery: '94%', city: 'São Paulo', neighborhood: 'Moema' },
        { title: 'Motorola Edge 40 Neo 256GB', price: '1350', minPrice: '1200', storage: '256 GB', battery: '96%', city: 'Campinas', neighborhood: 'Cambuí' },
      ];

      for (const ph of phones) {
        await page.getByPlaceholder('Ex: iPhone 13 128 GB Azul').fill(ph.title);
        await page.getByPlaceholder('85%').fill(ph.battery);
        await page.locator('input[type="number"]').nth(0).fill(ph.price);
        await page.locator('input[type="number"]').nth(1).fill(ph.minPrice);
        await page.getByPlaceholder('São Paulo').fill(ph.city);
        await page.getByPlaceholder('Pinheiros').fill(ph.neighborhood);
        await page.getByRole('button', { name: 'Salvar celular' }).click();
        await page.getByText(ph.title).waitFor({ state: 'visible', timeout: 8000 });
      }

      // Verifica contador de 3 celulares
      await page.getByText('Celulares cadastrados (3)').waitFor({ state: 'visible' });

      // Prepara anúncios para o primeiro celular (OLX + Facebook) e segundo (Só OLX)
      await page.getByRole('button', { name: /Preparar OLX \+ Facebook/i }).first().click();
      await page.getByText(/Rascunhos preparados na fila/i).waitFor({ state: 'visible', timeout: 8000 });
      await page.getByRole('button', { name: 'Só OLX' }).nth(1).click();
      await page.getByText(/Rascunhos preparados na fila/i).waitFor({ state: 'visible', timeout: 8000 });

      // Vai para Anúncios e verifica se os 3 rascunhos aparecem
      await page.getByRole('button', { name: 'Anúncios' }).click();
      await page.getByText('Anúncios na OLX e Facebook (3)').waitFor({ state: 'visible' });

      // Verifica DEFEITO CONHECIDO DE CONTRATO (ListingsView.jsx lê l.product_id / l.updated_at em vez de productId / updatedAt)
      const firstRowText = await page.locator('tbody tr').first().innerText();
      assert.match(
        firstRowText,
        /iPhone 13|Samsung Galaxy|Motorola Edge/i,
        `CONTRATO QUEBRADO em ListingsView.jsx: coluna Produto não exibe título do celular (l.product_id vs l.productId). Linha renderizada: "${firstRowText}"`,
      );

      assert.equal(pageErrors.length, 0);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // 4. PERSONA 2 — VENDEDOR OCUPADO (Pausa de Worker + Conversas + Aprovações UI)
  // =========================================================================
  await t.test('Persona 2 (Vendedor ocupado): pausa worker na Visão Geral e resolve aprovação em Conversas', async () => {
    // Cria uma conversa real de comprador com proposta via NegotiationEngine para testar a UI de Conversas e Aprovações
    const products = app.store.listProducts();
    const targetProd = products[0];
    assert.ok(targetProd, 'Produto cadastrado na Persona 7 deve existir.');

    await app.negotiation.processIncomingBuyerMessage({
      platform: 'olx',
      conversationExternalId: 'olx-thread-persona2',
      messageExternalId: 'msg-p2-1',
      productId: targetProd.id,
      buyerName: 'Carlos Comprador',
      buyerHandle: '@carlos_sp',
      text: 'Olá, aceita R$ 2.500 no Pix hoje no shopping?',
    });

    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const { pageErrors } = attachErrorCollectors(page);

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await dismissWizardIfOpen(page);

      // Testa Conversas & Aprovações
      await page.locator('.nav-item', { hasText: 'Conversas' }).click();
      await page.getByText(/Aprovações de descontos e fechamento/i).waitFor({ state: 'visible', timeout: 8000 });

      // Verifica se o nome do comprador real aparece na lista (CONTRATO: c.buyer_name vs c.buyerName)
      const chatListText = await page.locator('.chat-list').innerText();
      assert.match(
        chatListText,
        /Carlos Comprador/,
        `CONTRATO QUEBRADO em ConversationsView.jsx: exibe nome genérico "Comprador" em vez de "Carlos Comprador" (c.buyer_name vs c.buyerName). Texto: "${chatListText}"`,
      );

      // Responde ao comprador via formulário da UI
      await page.getByPlaceholder('Escreva uma resposta para o comprador...').fill('Consigo fechar por R$ 1.300 no Pix.');
      await page.getByRole('button', { name: 'Enviar' }).click();
      await page.getByText('Consigo fechar por R$ 1.300 no Pix.').waitFor({ state: 'visible' });

      // Aprova a solicitação pendente via botão UI
      await page.getByRole('button', { name: 'Aprovar' }).first().click();
      await page.waitForTimeout(400);

      // Volta para Visão Geral e testa botão Pausar automação -> deve mudar para Retomar automação
      await page.getByRole('button', { name: 'Visão Geral' }).click();
      await page.getByRole('button', { name: 'Pausar automação' }).click();
      await page.waitForTimeout(500);
      const hasResumeBtn = await page.getByRole('button', { name: 'Retomar automação' }).isVisible().catch(() => false);
      assert.equal(
        hasResumeBtn,
        true,
        'CONTRATO QUEBRADO em OverviewView.jsx: botão "Pausar automação" nunca alterna para "Retomar automação" (lê data.workerPaused em vez de data.worker.paused).',
      );

      assert.equal(pageErrors.length, 0);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // 5. PERSONA 3 — NOTEBOOK 8 GB (Configuração de IA em Configurações)
  // =========================================================================
  await t.test('Persona 3 (Notebook 8 GB): configura IA determinística e verifica persistência visual', async () => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const { pageErrors } = attachErrorCollectors(page);

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await dismissWizardIfOpen(page);

      await page.getByRole('button', { name: 'Configurações' }).click();
      await page.getByRole('heading', { name: 'Inteligência Artificial' }).waitFor({ state: 'visible' });

      // Seleciona modo determinístico e ativa opt-in nuvem, salva e recarrega
      await page.locator('select.select').first().selectOption('deterministic');
      await page.getByRole('button', { name: /Salvar IA/i }).click();
      await page.getByText(/Configuração de IA salva/i).waitFor({ state: 'visible' });

      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Configurações' }).click();
      await page.locator('select.select').first().waitFor({state:'visible'});
      const selectedMode = await page.locator('select.select').first().inputValue();
      assert.equal(
        selectedMode,
        'deterministic',
        `CONTRATO QUEBRADO em SettingsView.jsx: após recarregar, select volta para "${selectedMode}" porque lê res.mode em vez de res.preferredMode.`,
      );

      assert.equal(pageErrors.length, 0);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // 6. PERSONA 4 — PC POTENTE (ModelRegistry, EvalEngine e Capacidades)
  // =========================================================================
  await t.test('Persona 4 (PC potente): inspeciona ModelRegistry, EvalEngine e Capacidades em Ferramentas avançadas', async () => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const { pageErrors, httpErrors } = attachErrorCollectors(page);

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await dismissWizardIfOpen(page);

      await page.getByRole('button', { name: 'Ferramentas avançadas' }).click();
      await page.getByText(/Registro de Modelos \(ModelRegistry\)/i).waitFor({ state: 'visible' });

      // Verifica se a tabela de modelos renderizou
      await page.getByText('qwen3.5-0.8b').waitFor({ state: 'visible' });

      // Clica em "Executar benchmark (EvalEngine)"
      await page.getByRole('button', { name: /Executar benchmark \(EvalEngine\)/i }).click();
      await page.waitForTimeout(800);

      const preText = await page.locator('pre').first().innerText().catch(() => '');
      assert.doesNotMatch(
        preText,
        /Endpoint \/api\/ai\/eval indisponível/i,
        `CONTRATO QUEBRADO em api.js vs server.js: botão EvalEngine chama POST /api/ai/eval (404), mas backend expõe POST /api/ai/benchmark. Saída: ${preText}`,
      );

      // Verifica se a tabela de Capacidades por Plataforma renderizou
      const capVisible = await page.getByText('Capacidades por Plataforma e Operação').isVisible().catch(() => false);
      assert.equal(
        capVisible,
        true,
        'CONTRATO QUEBRADO em AdvancedToolsView.jsx: tabela "Capacidades por Plataforma e Operação" nunca renderiza pois espera array/items mas backend retorna { engine, platforms, persisted }.',
      );

      assert.equal(pageErrors.length, 0);
      assert.equal(httpErrors.length, 0, `Erros HTTP detectados: ${JSON.stringify(httpErrors)}`);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // 7. PERSONA 8 — USUÁRIO POUCO EXPERIENTE (Backups, Recuperação e Teach Studio)
  // =========================================================================
  await t.test('Persona 8 (Usuário pouco experiente): cria backup, verifica exibição e restauração', async () => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const { pageErrors } = attachErrorCollectors(page);

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await dismissWizardIfOpen(page);

      await page.getByRole('button', { name: 'Configurações' }).click();
      await page.getByRole('button', { name: /Criar backup agora/i }).click();
      await page.getByText(/Backup criado com verificação SHA-256/i).waitFor({ state: 'visible', timeout: 8000 });

      const backupCardText = await page.locator('.card', { hasText: 'Backups e Restauração' }).innerText();
      assert.doesNotMatch(
        backupCardText,
        /\bundefined\b/,
        `CONTRATO QUEBRADO em SettingsView.jsx: backup exibido como "undefined" (lê b.file_path em vez de b.filePath). Texto: "${backupCardText}"`,
      );

      assert.equal(pageErrors.length, 0);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // 8. LAYOUT, RESPONSIVIDADE, ESCALA (1366x768, 1920x1080, 125%, 150%) E TECLADO
  // =========================================================================
  await t.test('Layout, Escalas (1366x768, 1920x1080, 125%, 150%) e Foco por Teclado (Tab)', async () => {
    const viewports = [
      { label: '1366x768 @ 100%', width: 1366, height: 768, deviceScaleFactor: 1 },
      { label: '1920x1080 @ 100%', width: 1920, height: 1080, deviceScaleFactor: 1 },
      { label: '1366x768 @ 125% (1093x614 efetivo)', width: 1093, height: 614, deviceScaleFactor: 1.25 },
      { label: '1366x768 @ 150% (911x512 efetivo)', width: 911, height: 512, deviceScaleFactor: 1.5 },
    ];

    const tabs = ['Visão Geral', 'Produtos', 'Anúncios', 'Conversas', 'Atividade', 'Configurações', 'Ferramentas avançadas'];

    for (const vp of viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.deviceScaleFactor,
      });
      const page = await context.newPage();
      const { pageErrors } = attachErrorCollectors(page);

      try {
        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await dismissWizardIfOpen(page);

        for (const tab of tabs) {
          await page.getByRole('button', { name: tab, exact: false }).first().click();
          await page.waitForTimeout(150);
          const ov = await checkHorizontalOverflow(page);
          assert.ok(
            ov.overflowPx <= 2,
            `Overflow horizontal em "${tab}" no viewport ${vp.label}: scrollWidth=${ov.scrollWidth} > clientWidth=${ov.clientWidth} (+${ov.overflowPx}px)`,
          );
        }

        // Verifica foco por teclado (Tab) na navegação
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        const activeTag = await page.evaluate(() => document.activeElement?.tagName || '');
        assert.ok(['BUTTON', 'INPUT', 'SELECT', 'A', 'TEXTAREA'].includes(activeTag), `Foco Tab inesperado em ${vp.label}: ${activeTag}`);
        assert.equal(pageErrors.length, 0, `Erros JS em ${vp.label}: ${pageErrors.join('; ')}`);
      } finally {
        await context.close();
      }
    }
  });
  await t.test('Contingência: pacote de publicação realista não altera estado do anúncio', async () => {
    const p=app.store.addProduct({title:'Celular QA contingência',price:1234.56,description:'Aparelho sintético de laboratório'});
    const listing=app.store.saveListingDraft(p.id,'olx',{title:p.title,priceCents:p.priceCents,description:p.description,photos:[],platform:'olx'});
    const context=await browser.newContext({viewport:{width:1366,height:768}});
    const page=await context.newPage();
    const {pageErrors}=attachErrorCollectors(page);
    try {
      await page.goto(baseUrl,{waitUntil:'networkidle'});
      await dismissWizardIfOpen(page);
      await page.getByRole('button',{name:'Anúncios',exact:true}).click();
      const row=page.getByRole('row').filter({hasText:'Celular QA contingência'});
      await row.getByRole('button',{name:'Preparar publicação'}).click();
      const panel=page.getByRole('region',{name:'Pacote de publicação assistida'});
      await panel.waitFor({state:'visible'});
      assert.equal(await panel.locator('textarea').nth(1).inputValue(),'1234,56');
      assert.equal(await panel.locator('textarea').last().inputValue(),'https://www.olx.com.br/anunciar');
      assert.equal(app.store.getListing(listing.id).externalUrl,null);
      assert.notEqual(app.store.getListing(listing.id).status,'published');
      await panel.getByRole('button',{name:'Fechar pacote'}).click();
      assert.equal(await panel.count(),0);
      assert.equal(pageErrors.length,0);
    } finally {await context.close();}
  });

});
