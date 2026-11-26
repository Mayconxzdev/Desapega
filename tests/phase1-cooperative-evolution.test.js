import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Store } from '../src/store.js';
import { UniversalSkillCompiler } from '../src/browser/skill-compiler.js';
import { AdaptiveTaskPlanner, SUPPORTED_OBJECTIVES } from '../src/automation/task-planner.js';
import { CapabilityRegistry, registerBuiltinCapabilities } from '../src/automation/capability-registry.js';
import { SharedOperationalMemory } from '../src/automation/operational-memory.js';
import { ExperienceLearningEngine } from '../src/browser/experience-learning.js';
import { HybridAutomationEngine } from '../src/automation/router.js';

async function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-coop-evo-'));
  const store = new Store(dir);
  try {
    return await fn(store, dir);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('UniversalSkillCompiler compila IR para os 3 alvos, detecta limitações e rejeita payloads maliciosos/sensíveis', () => {
  const compiler = new UniversalSkillCompiler();
  assert.deepEqual(compiler.supportedTargets(), ['playwright', 'stagehand-descriptor', 'teach-template', 'puppeteer-replay']);

  const memory = new SharedOperationalMemory();
  const learning = new ExperienceLearningEngine({ operationalMemory: memory });

  const formOnlyIr = learning.learnFromExperience({
    platform: 'olx',
    operation: 'prepareForm',
    observedSteps: [
      { id: 's1', kind: 'observe', targetDescriptor: { label: 'Título' } },
      { id: 's2', kind: 'fill', inputRef: 'title', targetDescriptor: { label: 'Título' } },
      { id: 's3', kind: 'select', inputRef: 'condition', targetDescriptor: { label: 'Condição' } },
    ],
  });

  // 1. Compilação compatível para os 3 alvos
  const pwRes = compiler.compile(formOnlyIr, 'playwright');
  assert.equal(pwRes.target, 'playwright');
  assert.equal(pwRes.compatible, true);
  assert.equal(pwRes.supportedSteps.length, 3);
  assert.equal(pwRes.unsupportedSteps.length, 0);

  const shRes = compiler.compile(formOnlyIr, 'stagehand-descriptor');
  assert.equal(shRes.target, 'stagehand-descriptor');
  assert.equal(shRes.compatible, true);
  assert.equal(shRes.supportedSteps.length, 3);

  const teachRes = compiler.compile(formOnlyIr, 'teach-template');
  assert.equal(teachRes.target, 'teach-template');
  assert.equal(teachRes.compatible, true);
  assert.equal(teachRes.supportedSteps.length, 2); // observe vira passiveCheck
  assert.ok(teachRes.limitations.length >= 1);

  // 2. Detecção de limitações quando há upload / request_commit no stagehand-descriptor
  const publishIr = learning.learnFromExperience({
    platform: 'olx',
    operation: 'publish',
    observedSteps: [
      { id: 'p1', kind: 'fill', inputRef: 'title', targetDescriptor: { label: 'Título' } },
      { id: 'p2', kind: 'upload', inputRef: 'photos', targetDescriptor: { label: 'Fotos' } },
      { id: 'p3', kind: 'request_commit', targetDescriptor: { role: 'button', name: 'Publicar' } },
    ],
  });

  const shLimited = compiler.compile(publishIr, 'stagehand-descriptor');
  assert.equal(shLimited.compatible, false);
  assert.equal(shLimited.unsupportedSteps.length, 2);
  assert.ok(shLimited.limitations.some((l) => l.includes('upload')));
  assert.ok(shLimited.limitations.some((l) => l.includes('request_commit')));

  // 3. Rejeição de payload executável / sensível / alvo desconhecido
  const maliciousIr = {
    ...formOnlyIr,
    steps: [
      {
        id: 'bad-1',
        kind: 'fill',
        inputRef: 'title',
        targetDescriptor: { label: '<script>alert(1)</script>' },
      },
    ],
  };
  assert.throws(() => compiler.compile(maliciousIr, 'playwright'), /inválida|proibido/i);

  const requirePayloadIr = {
    ...formOnlyIr,
    steps: [
      {
        id: 'bad-2',
        kind: 'fill',
        inputRef: 'title',
        targetDescriptor: { label: 'require("child_process")' },
      },
    ],
  };
  assert.throws(() => compiler.compile(requirePayloadIr, 'playwright'), /proibido|inválida/i);

  const secretIr = {
    ...formOnlyIr,
    steps: [
      {
        id: 'bad-3',
        kind: 'fill',
        inputRef: 'minPriceCents',
        targetDescriptor: { label: 'Piso secreto' },
      },
    ],
  };
  assert.throws(() => compiler.compile(secretIr, 'playwright'), /inválida|proibido/i);

  assert.throws(() => compiler.compile(formOnlyIr, 'unknown-target'), /não suportado/i);
});

test('AdaptiveTaskPlanner adapta orçamento e modo de cooperação por perfil de hardware e skill qualificada', () => {
  const planner = new AdaptiveTaskPlanner();
  assert.deepEqual(planner.supportedObjectives(), [...SUPPORTED_OBJECTIVES]);

  // 1. Hardware baixo (<=8GB) -> modo sequential, sem VLM/IA paralela
  const lowPlan = planner.plan({
    objective: 'publish',
    platform: 'olx',
    hardwareProfile: { ramGb: 4, lowMemoryProfile: true },
  });
  assert.equal(lowPlan.hardwareTier, 'low');
  assert.equal(lowPlan.cooperationMode, 'sequential');
  assert.equal(lowPlan.budget.allowLocalVlm, false);
  assert.equal(lowPlan.budget.maxAiCalls, 0);
  assert.equal(lowPlan.verificationPlan.requirePostCommitCheck, true);
  assert.ok(lowPlan.preconditions.includes('allowed_domain:olx'));

  // 2. Hardware alto (>=16GB) sem skill qualificada -> modo consensual para publish, parallel para readInbox
  const highPublish = planner.plan({
    objective: 'publish',
    platform: 'facebook',
    hardwareProfile: { ramGb: 16, lowMemoryProfile: false },
  });
  assert.equal(highPublish.hardwareTier, 'high');
  assert.equal(highPublish.cooperationMode, 'consensual');
  assert.equal(highPublish.budget.allowLocalVlm, true);
  assert.equal(highPublish.budget.maxParallelObservers, 3);

  const highInbox = planner.plan({
    objective: 'readInbox',
    platform: 'olx',
    hardwareProfile: { ramGb: 16, lowMemoryProfile: false },
  });
  assert.equal(highInbox.cooperationMode, 'parallel');
  assert.equal(highInbox.verificationPlan.requireIdentityMatch, true);

  // 3. Skill qualificada -> modo deterministic independente do hardware
  const detPlan = planner.plan({
    objective: 'editListing',
    platform: 'olx',
    knownSkill: { revision: 2, qualification: { level: 'qualified' } },
    hardwareProfile: { ramGb: 16 },
  });
  assert.equal(detPlan.cooperationMode, 'deterministic');
  assert.equal(detPlan.usesKnownSkill, true);
  assert.equal(detPlan.skillRevision, 2);

  // 4. Todos os 5 objetivos geram plano válido
  for (const objective of SUPPORTED_OBJECTIVES) {
    const p = planner.plan({ objective, platform: 'lab', hardwareProfile: { ramGb: 12 } });
    assert.equal(p.objective, objective);
    assert.ok(p.steps.length >= 3);
    assert.ok(p.verificationPlan.checks.length >= 2);
  }

  assert.throws(() => planner.plan({ objective: 'unknown_op', platform: 'lab' }), /não suportado/i);
});

test('CapabilityRegistry: rank() e select() hardware-aware e por taskClass com score 0 para indisponíveis', () => {
  const reg = registerBuiltinCapabilities(new CapabilityRegistry(), {
    localVisionReady: true,
    agentBrowserReady: false,
  });

  // Registra evidência medida
  reg.recordOutcome('adaptive-dom-signature', { ok: true, latencyMs: 80 });
  reg.recordOutcome('adaptive-dom-signature', { ok: true, latencyMs: 90 });
  reg.recordOutcome('testing-library-dom', { ok: true, latencyMs: 110 });
  reg.recordOutcome('local-vision', { ok: true, latencyMs: 1200 });

  // 1. Low RAM exclui local-vision (score 0 no rank e ausente no select)
  const lowRank = reg.rank({
    operation: 'publish',
    mode: 'observe',
    requiredScope: 'lab',
    hardwareProfile: { ramGb: 4, lowMemoryProfile: true },
    taskClass: 'visual_ambiguity',
  });
  const lowVlm = lowRank.find((r) => r.id === 'local-vision');
  assert.equal(lowVlm.score, 0);
  const unavailableAb = lowRank.find((r) => r.id === 'agent-browser');
  assert.equal(unavailableAb.score, 0);

  const lowSelected = reg.select({
    operation: 'publish',
    mode: 'observe',
    requiredScope: 'lab',
    hardwareProfile: { ramGb: 4, lowMemoryProfile: true },
    taskClass: 'visual_ambiguity',
  });
  assert.equal(lowSelected.some((c) => c.id === 'local-vision'), false);

  // 2. High RAM com visual_ambiguity inclui local-vision com score > 0
  const highRank = reg.rank({
    operation: 'publish',
    mode: 'observe',
    requiredScope: 'lab',
    hardwareProfile: { ramGb: 32, lowMemoryProfile: false },
    taskClass: 'visual_ambiguity',
  });
  assert.ok(highRank.find((r) => r.id === 'local-vision').score > 0);

  // 3. known_form prioriza playwright-deterministic
  const knownRank = reg.rank({
    operation: 'publish',
    mode: 'observe',
    requiredScope: 'fixture',
    hardwareProfile: { ramGb: 16 },
    taskClass: 'known_form',
  });
  assert.equal(knownRank[0].id, 'playwright-deterministic');
});

test('Ciclo experiência -> candidato -> qualificação -> rollback e HybridAutomationEngine.getCooperativeStatus()', () =>
  withTempStore(async (store, dir) => {
    const engine = new HybridAutomationEngine({
      config: { dataDir: dir, ramGb: 16 },
      store,
    });

    // 1. Registra experiência rev 1 e qualifica
    const rev1 = engine.recordProcedureExperience({
      platform: 'lab',
      operation: 'publish',
      observedSteps: [
        { id: 's1', kind: 'fill', inputRef: 'title', targetDescriptor: { label: 'Título' } },
        { id: 's2', kind: 'fill', inputRef: 'price', targetDescriptor: { label: 'Preço' } },
        { id: 's3', kind: 'request_commit', targetDescriptor: { role: 'button', name: 'Publicar' } },
      ],
      evidenceRefs: ['ev-lab-1'],
    });
    assert.equal(rev1.revision, 1);
    assert.equal(rev1.qualification.level, 'candidate');

    const q1 = engine.qualifyProcedure('lab', 'publish', 1, {
      positivePassed: true,
      negativePassed: true,
      evidenceRefs: ['ev-pos-1', 'ev-neg-1'],
    });
    assert.equal(q1.promoted, true);

    // 2. Cria e qualifica rev 2 (rev 1 vira superseded)
    const rev2 = engine.recordProcedureExperience({
      platform: 'lab',
      operation: 'publish',
      observedSteps: [
        { id: 's1', kind: 'fill', inputRef: 'title', targetDescriptor: { label: 'Título do produto' } },
        { id: 's2', kind: 'request_commit', targetDescriptor: { role: 'button', name: 'Publicar' } },
      ],
      evidenceRefs: ['ev-lab-2'],
    });
    assert.equal(rev2.revision, 2);
    assert.equal(rev2.rollbackRevision, 1);

    const q2 = engine.qualifyProcedure('lab', 'publish', 2, {
      positivePassed: true,
      negativePassed: true,
      evidenceRefs: ['ev-pos-2', 'ev-neg-2'],
    });
    assert.equal(q2.promoted, true);

    // 3. Executa resoluções reais (1 hit determinístico, 1 recuperação adaptativa) e confere eventos + taxa medida
    const page = {
      url: () => 'http://127.0.0.1:4177/lab',
      locator: (css) => ({ count: async () => (css === '#ok' ? 1 : 0) }),
      getByLabel: (_hint, opts) => ({ count: async () => (opts?.exact === false ? 1 : 0) }),
      getByPlaceholder: () => ({ count: async () => 0 }),
    };

    const detRes = await engine.resolveWithRecovery(
      page,
      { kind: 'fill', operation: 'publish', selector: { css: '#ok' } },
      { platform: 'lab' }
    );
    assert.equal(detRes.tier, 'deterministic');

    const adaRes = await engine.resolveWithRecovery(
      page,
      { kind: 'fill', operation: 'publish', selector: { css: '#broken', label: 'Título' } },
      { platform: 'lab' }
    );
    assert.equal(adaRes.tier, 'semantic');

    // 4. Rollback restaura rev 1 e coloca rev 2 em quarentena
    const restored = engine.rollbackSkill('lab', 'publish', 'layout_drift_detected');
    assert.equal(restored.revision, 1);
    assert.equal(restored.qualification.level, 'qualified');

    const revs = engine.learningEngine.listRevisions('lab', 'publish');
    assert.equal(revs.find((r) => r.revision === 2).qualification.level, 'quarantined');

    // 5. getCooperativeStatus() expõe todos os contratos esperados pela API/UI
    const status = engine.getCooperativeStatus();
    assert.equal(status.hardwareProfile.ramGb, 16);
    assert.ok(status.capabilities);
    assert.ok(Array.isArray(status.rankedByTask.known_form));
    assert.ok(Array.isArray(status.rankedByTask.changed_form));
    assert.ok(Array.isArray(status.rankedByTask.visual_ambiguity));
    assert.ok(status.observations);
    assert.ok(status.operationalMemory.domains);
    assert.equal(status.learning.totalSkills, 1);
    assert.equal(status.learning.qualifiedCount, 1);
    assert.equal(status.learning.deterministicReuseRate, 0.5);
    assert.equal(status.learning.skills[0].activeRevision, 1);
    assert.deepEqual(status.plannerSupportedObjectives, [...SUPPORTED_OBJECTIVES]);

    // 6. Verifica eventos de domínio emitidos no SQLite audit log
    const auditLogs = store.listAudit(50);
    const actions = auditLogs.map((a) => a.action);
    assert.ok(actions.includes('event.ProcedureCandidateCreated'));
    assert.ok(actions.includes('event.ProcedureQualified'));
    assert.ok(actions.includes('event.CapabilityHealthChanged'));
  }));
