import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { SharedOperationalMemory, MEMORY_DOMAINS } from '../src/automation/operational-memory.js';
import { ExperienceLearningEngine, validateSkillRevision } from '../src/browser/experience-learning.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-memory-'));
}

test('A08: SharedOperationalMemory segrega os 8 domínios, persiste em SQLite e bloqueia vazamentos', () => {
  const dir = makeTempDir();
  let store = new Store(dir);
  let reopened = null;
  try {
    const memory = new SharedOperationalMemory({ store });

    assert.equal(Object.keys(MEMORY_DOMAINS).length, 8);

    // Grava conhecimento transferível sem segredos
    const sem = memory.put('semantic', 'field:price:olx', { label: 'Preço', role: 'textbox' }, { platform: 'olx' });
    assert.equal(sem.revision, 1);

    // Comercial exige productId e fica segregado
    assert.throws(() => memory.put('commercial', 'fact:nf', { hasReceipt: true }), /productId/i);
    const com = memory.put('commercial', 'fact:nf', { hasReceipt: true }, { productId: 'prod-iphone-13' });
    assert.equal(com.productId, 'prod-iphone-13');

    // Transferível não pode ser atrelado a productId específico
    assert.throws(() => memory.put('procedural', 'skill:bad', { steps: [] }, { productId: 'prod-1' }), /MEMORY_SEGREGATION_VIOLATION|segrega|transferível/i);

    // Bloqueia vazamento de preço mínimo privado, cookies, CPF, telefone e script executável
    assert.throws(() => memory.put('procedural', 'leak-min', { note: 'minPriceCents=175000' }), /MEMORY_PRIVACY_VIOLATION|rejeitou/i);
    assert.throws(() => memory.put('semantic', 'leak-cookie', { header: 'Set-Cookie: sid=abc1234567890' }), /MEMORY_PRIVACY_VIOLATION|rejeitou/i);
    assert.throws(() => memory.put('recovery', 'leak-script', { fix: '<script>evil()</script>' }), /MEMORY_PRIVACY_VIOLATION|rejeitou/i);
    assert.throws(() => memory.put('semantic', 'leak-cpf', { buyer: '123.456.789-00' }), /MEMORY_PRIVACY_VIOLATION|rejeitou/i);

    // Reabre SQLite e confirma persistência real
    store.close();
    store = null;
    reopened = new Store(dir);
    const memReopened = new SharedOperationalMemory({ store: reopened });
    assert.equal(memReopened.get('semantic', 'field:price:olx')?.data?.label, 'Preço');
    assert.equal(memReopened.get('commercial', 'fact:nf', { productId: 'prod-iphone-13' })?.data?.hasReceipt, true);
    assert.equal(memReopened.get('commercial', 'fact:nf', { productId: 'prod-outro' }), null);
  } finally {
    store?.close();
    reopened?.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('A05/A06/A07: ExperienceLearningEngine aprende IR parametrizada, qualifica, faz rollback e transfere conceito cross-platform com revalidação obrigatória', () => {
  const dir = makeTempDir();
  try {
    const store = new Store(dir);
    const memory = new SharedOperationalMemory({ store });
    const learning = new ExperienceLearningEngine({ operationalMemory: memory });

    // 1. Aprende experiência verificada na OLX (sem valores literais de aparelho)
    const rev1 = learning.learnFromExperience({
      platform: 'olx',
      operation: 'publish',
      formSignature: 'olx-celulares-v1',
      observedSteps: [
        { kind: 'fill', input: 'title', targetDescriptor: { label: 'Título' } },
        { kind: 'fill', input: 'price', targetDescriptor: { label: 'Preço' } },
        { kind: 'fill', input: 'description', targetDescriptor: { label: 'Descrição' } },
        { kind: 'upload', input: 'photos', targetDescriptor: { label: 'Fotos' } },
        { kind: 'request_commit', targetDescriptor: { role: 'button', name: 'Enviar anúncio' } },
      ],
      evidenceRefs: ['ev-olx-1'],
    });
    assert.equal(rev1.revision, 1);
    assert.equal(rev1.qualification.level, 'candidate');
    assert.equal(validateSkillRevision(rev1).valid, true);
    assert.equal(learning.getActiveQualified('olx', 'publish'), null);

    // Tentativa de promover sem teste negativo é recusada
    const denied = learning.qualifyRevision('olx', 'publish', 1, { positivePassed: true, negativePassed: false, evidenceRefs: ['ev-1'] });
    assert.equal(denied.promoted, false);

    // Qualificação completa promove rev 1
    const q1 = learning.qualifyRevision('olx', 'publish', 1, { positivePassed: true, negativePassed: true, testSuite: 'fixture-v1', evidenceRefs: ['ev-olx-pos', 'ev-olx-neg'] });
    assert.equal(q1.promoted, true);
    assert.equal(learning.getActiveQualified('olx', 'publish')?.revision, 1);

    // 2. Nova revisão (rev 2) é promovida, depois sofre drift e faz rollback para rev 1
    const rev2 = learning.learnFromExperience({
      platform: 'olx',
      operation: 'publish',
      formSignature: 'olx-celulares-v2',
      observedSteps: [
        { kind: 'fill', input: 'title', targetDescriptor: { label: 'Título do anúncio' } },
        { kind: 'fill', input: 'price', targetDescriptor: { label: 'Valor do anúncio' } },
        { kind: 'request_commit', targetDescriptor: { role: 'button', name: 'Publicar' } },
      ],
      evidenceRefs: ['ev-olx-2'],
    });
    assert.equal(rev2.rollbackRevision, 1);
    learning.qualifyRevision('olx', 'publish', 2, { positivePassed: true, negativePassed: true, evidenceRefs: ['ev-olx-2-q'] });
    assert.equal(learning.getActiveQualified('olx', 'publish')?.revision, 2);

    const rb = learning.quarantineAndRollback('olx', 'publish', 2, { reason: 'layout_drift_detected' });
    assert.equal(rb.quarantined, true);
    assert.equal(rb.rolledBackTo?.revision, 1);
    assert.equal(learning.getActiveQualified('olx', 'publish')?.revision, 1);

    // Revisão em quarentena não pode ser reativada diretamente
    const repromote = learning.qualifyRevision('olx', 'publish', 2, { positivePassed: true, negativePassed: true, evidenceRefs: ['ev-fake'] });
    assert.equal(repromote.promoted, false);

    // 3. Aprendizado cruzado (Gate A07): OLX -> Facebook gera candidato que exige revalidação na plataforma destino
    const transfer = learning.proposeCrossPlatformTransfer('olx', 'facebook', 'publish');
    assert.equal(transfer.created, true);
    assert.equal(transfer.candidate.platform, 'facebook');
    assert.equal(transfer.candidate.qualification.level, 'cross_platform_candidate');
    assert.equal(transfer.candidate.qualification.requiresTargetRevalidation, true);
    // Facebook ainda não tem revisão qualificada até passar pela própria qualificação
    assert.equal(learning.getActiveQualified('facebook', 'publish'), null);

    // Após revalidação independente no Facebook, promove normalmente
    const qFb = learning.qualifyRevision('facebook', 'publish', transfer.candidate.revision, {
      positivePassed: true,
      negativePassed: true,
      testSuite: 'facebook-fixture-v1',
      evidenceRefs: ['ev-fb-revalidated'],
    });
    assert.equal(qFb.promoted, true);
    assert.equal(learning.getActiveQualified('facebook', 'publish')?.revision, transfer.candidate.revision);

    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
