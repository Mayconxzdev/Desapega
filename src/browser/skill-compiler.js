import { ALLOWED_IR_STEP_KINDS, validateSkillRevision } from './experience-learning.js';

export const COMPILER_TARGETS = Object.freeze([
  'playwright',
  'stagehand-descriptor',
  'teach-template',
  'puppeteer-replay',
]);

const EXTRA_EXECUTABLE_PATTERNS = [
  /\b(?:require|import)\s*\(/i,
  /\bprocess\.(?:env|exit|mainModule|binding)\b/i,
  /\bchild_process\b/i,
  /\b(?:document\.cookie|localStorage|sessionStorage)\b/i,
  /\bFunction\s*\(/i,
];

function buildLocatorDescriptor(td = {}) {
  const out = {};
  if (td.testId) out.testId = String(td.testId);
  if (td.role) out.role = String(td.role);
  if (td.name) out.name = String(td.name);
  if (td.label) out.label = String(td.label);
  if (td.placeholder) out.placeholder = String(td.placeholder);
  if (td.semanticConcept) out.semanticConcept = String(td.semanticConcept);
  if (Array.isArray(td.candidateLabels)) out.candidateLabels = td.candidateLabels.map(String);
  return out;
}

function compileForPlaywright(revision) {
  const supportedSteps = [];
  const unsupportedSteps = [];
  const limitations = [];

  for (const step of revision.steps) {
    const td = buildLocatorDescriptor(step.targetDescriptor);
    if (!td.testId && !td.role && !td.label && !td.placeholder && !td.name && td.semanticConcept) {
      limitations.push(`Passo ${step.id}: sem seletor literal; depende de resolução semântica por conceito '${td.semanticConcept}'.`);
    }
    const actionMap = {
      observe: 'waitFor',
      validate: 'assertState',
      fill: 'fill',
      select: 'selectOption',
      upload: 'setInputFiles',
      transition: 'click',
      request_commit: 'gatedCommitClick',
      verify: 'readbackVerify',
    };
    supportedSteps.push({
      id: step.id,
      kind: step.kind,
      action: actionMap[step.kind] || step.kind,
      inputRef: step.inputRef ?? null,
      template: step.inputRef ? `{{${step.inputRef}}}` : null,
      selector: td,
      precondition: step.precondition ?? 'page_allowed_and_no_challenge',
      expectedObservation: step.expectedObservation ?? null,
      timeout: Number.isFinite(Number(step.timeout)) ? Number(step.timeout) : 5000,
      critical: step.kind === 'request_commit',
      effectClass: step.effectClass || (step.kind === 'request_commit' ? 'external_commit' : 'local_form_mutation'),
    });
  }

  return {
    target: 'playwright',
    compatible: unsupportedSteps.length === 0 && supportedSteps.length > 0,
    supportedSteps,
    unsupportedSteps,
    limitations,
    compiled: {
      executor: 'playwright',
      skillId: revision.skillId,
      revision: revision.revision,
      platform: revision.platform,
      operation: revision.operation,
      preconditions: [...(revision.preconditions ?? [])],
      steps: supportedSteps,
      verificationPlan: revision.verificationPlan ?? { requireIndependentReadback: true },
    },
  };
}

function compileForStagehandDescriptor(revision) {
  const supportedSteps = [];
  const unsupportedSteps = [];
  const limitations = [];

  for (const step of revision.steps) {
    if (step.kind === 'upload') {
      unsupportedSteps.push({ id: step.id, kind: step.kind, reason: 'Stagehand descriptor não suporta upload nativo de arquivos.' });
      limitations.push(`Passo ${step.id} (upload): incompatível com stagehand-descriptor; requer Playwright/NativeFileDialog.`);
      continue;
    }
    if (step.kind === 'request_commit') {
      unsupportedSteps.push({ id: step.id, kind: step.kind, reason: 'Commit externo nunca é delegado ao Stagehand; exige portão do núcleo.' });
      limitations.push(`Passo ${step.id} (request_commit): bloqueado em stagehand-descriptor por regra normativa de commit separado.`);
      continue;
    }

    const td = buildLocatorDescriptor(step.targetDescriptor);
    const hint = td.label || td.placeholder || td.name || td.semanticConcept || step.inputRef || step.id;
    supportedSteps.push({
      id: step.id,
      kind: step.kind,
      mode: step.kind === 'observe' || step.kind === 'validate' || step.kind === 'verify' ? 'observe' : 'act',
      instruction: `${step.kind}: ${String(hint).slice(0, 80)}`,
      inputRef: step.inputRef ?? null,
      selectorHints: td,
      timeout: Number.isFinite(Number(step.timeout)) ? Number(step.timeout) : 5000,
    });
  }

  return {
    target: 'stagehand-descriptor',
    compatible: unsupportedSteps.length === 0 && supportedSteps.length > 0,
    supportedSteps,
    unsupportedSteps,
    limitations,
    compiled: {
      executor: 'stagehand-descriptor',
      skillId: revision.skillId,
      revision: revision.revision,
      platform: revision.platform,
      operation: revision.operation,
      descriptors: supportedSteps,
    },
  };
}

function compileForTeachTemplate(revision) {
  const supportedSteps = [];
  const unsupportedSteps = [];
  const limitations = [];
  const passiveChecks = [];

  for (const step of revision.steps) {
    const td = buildLocatorDescriptor(step.targetDescriptor);
    if (['observe', 'validate', 'verify'].includes(step.kind)) {
      passiveChecks.push({ id: step.id, kind: step.kind, expectedObservation: step.expectedObservation ?? null });
      limitations.push(`Passo ${step.id} (${step.kind}): convertido em verificação passiva no teach-template.`);
      continue;
    }
    const mappedKind = step.kind === 'transition' || step.kind === 'request_commit' ? 'click' : step.kind;
    supportedSteps.push({
      irVersion: 2,
      id: step.id,
      kind: mappedKind,
      selector: td,
      semanticLocators: td,
      input: step.inputRef ?? null,
      template: step.inputRef ? `{{${step.inputRef}}}` : null,
      params: step.inputRef ? { key: step.inputRef, template: `{{${step.inputRef}}}` } : null,
      preconditions: { requireAllowedDomain: true },
      postconditions: step.expectedObservation ?? null,
      recovery: { strategy: 'deterministic->semantic->visual' },
      critical: step.kind === 'request_commit',
    });
  }

  return {
    target: 'teach-template',
    compatible: unsupportedSteps.length === 0 && supportedSteps.length > 0,
    supportedSteps,
    unsupportedSteps,
    limitations,
    compiled: {
      executor: 'teach-template',
      skillId: revision.skillId,
      revision: revision.revision,
      platform: revision.platform,
      operation: revision.operation,
      steps: supportedSteps,
      passiveChecks,
    },
  };
}

function compileForPuppeteerReplay(revision) {
  const supportedSteps = [];
  const unsupportedSteps = [];
  const limitations = [];

  for (const step of revision.steps) {
    const td = buildLocatorDescriptor(step.targetDescriptor);
    const selectors = [];
    if (td.testId) selectors.push([`[data-testid="${td.testId}"]`]);
    if (td.label) selectors.push([`aria/${td.label}`]);
    if (td.name) selectors.push([`[name="${td.name}"]`]);
    if (td.placeholder) selectors.push([`[placeholder="${td.placeholder}"]`]);

    if (step.kind === 'upload') {
      unsupportedSteps.push({ id: step.id, kind: step.kind, reason: 'Puppeteer Replay JSON não representa upload de arquivos parametrizado com segurança.' });
      limitations.push(`Passo ${step.id} (upload): requer Playwright File Chooser ou UIA nativa.`);
      continue;
    }

    if (['observe', 'validate', 'verify'].includes(step.kind)) {
      supportedSteps.push({
        type: 'waitForElement',
        selectors: selectors.length > 0 ? selectors : [['body']],
        timeout: Number.isFinite(Number(step.timeout)) ? Number(step.timeout) : 5000,
      });
      continue;
    }

    if (step.kind === 'fill' || step.kind === 'select') {
      supportedSteps.push({
        type: 'change',
        selectors: selectors.length > 0 ? selectors : [['input']],
        value: step.inputRef ? `{{${step.inputRef}}}` : '',
        timeout: Number.isFinite(Number(step.timeout)) ? Number(step.timeout) : 5000,
      });
      continue;
    }

    if (step.kind === 'transition' || step.kind === 'request_commit') {
      supportedSteps.push({
        type: 'click',
        selectors: selectors.length > 0 ? selectors : [['button']],
        gatedCommit: step.kind === 'request_commit',
        timeout: Number.isFinite(Number(step.timeout)) ? Number(step.timeout) : 5000,
      });
    }
  }

  return {
    target: 'puppeteer-replay',
    compatible: unsupportedSteps.length === 0 && supportedSteps.length > 0,
    supportedSteps,
    unsupportedSteps,
    limitations,
    compiled: {
      title: `${revision.platform}:${revision.operation}:${revision.skillId}@${revision.revision}`,
      steps: supportedSteps,
    },
  };
}

/**
 * Converte uma gravação compatível com Chrome DevTools Recorder / @puppeteer/replay
 * em uma SkillRevision IR v2 parametrizada e livre de segredos.
 */
export function importPuppeteerReplayRecording(recording, { skillId = 'imported-replay', platform = 'lab', operation = 'publish' } = {}) {
  if (!recording || !Array.isArray(recording.steps) || recording.steps.length === 0) {
    throw Object.assign(new Error('Gravação Puppeteer Replay inválida ou vazia.'), { code: 'INVALID_REPLAY_RECORDING' });
  }
  const serialized = JSON.stringify(recording);
  if (EXTRA_EXECUTABLE_PATTERNS.some((rx) => rx.test(serialized))) {
    throw Object.assign(new Error('Gravação Puppeteer Replay rejeitada por padrão executável.'), { code: 'INVALID_REPLAY_RECORDING' });
  }

  const steps = [];
  let idx = 0;
  for (const raw of recording.steps) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.type === 'setViewport' || raw.type === 'navigate') continue;
    const flatSelectors = Array.isArray(raw.selectors) ? raw.selectors.flat().map(String) : [];
    const ariaSel = flatSelectors.find((s) => s.startsWith('aria/'));
    const label = ariaSel ? ariaSel.slice(5) : null;
    const td = {};
    if (label) td.label = label;
    if (!label && flatSelectors[0]) td.name = flatSelectors[0].slice(0, 80);

    if (raw.type === 'change') {
      idx += 1;
      const paramKey = label ? label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `field_${idx}` : `field_${idx}`;
      steps.push({
        id: `replay-${idx}`,
        kind: 'fill',
        inputRef: paramKey,
        targetDescriptor: td,
        timeout: Number.isFinite(Number(raw.timeout)) ? Number(raw.timeout) : 5000,
      });
    } else if (raw.type === 'click') {
      idx += 1;
      steps.push({
        id: `replay-${idx}`,
        kind: raw.gatedCommit ? 'request_commit' : 'transition',
        targetDescriptor: td,
        timeout: Number.isFinite(Number(raw.timeout)) ? Number(raw.timeout) : 5000,
      });
    } else if (raw.type === 'waitForElement') {
      idx += 1;
      steps.push({
        id: `replay-${idx}`,
        kind: 'observe',
        targetDescriptor: td,
        timeout: Number.isFinite(Number(raw.timeout)) ? Number(raw.timeout) : 5000,
      });
    }
  }

  if (steps.length === 0) {
    throw Object.assign(new Error('Nenhum passo compatível encontrado na gravação Puppeteer Replay.'), { code: 'INVALID_REPLAY_RECORDING' });
  }

  return {
    skillId,
    revision: 1,
    schemaVersion: 2,
    provenance: 'puppeteer-replay-import',
    platform,
    operation,
    steps,
    preconditions: ['page_allowed_and_no_challenge'],
    qualification: { level: 'candidate', source: 'puppeteer-replay' },
  };
}

/**
 * Compilador universal de SkillRevision IR para executores compatíveis,
 * rejeitando payloads executáveis/sensíveis e sinalizando limitações reais por alvo.
 */
export class UniversalSkillCompiler {
  supportedTargets() {
    return [...COMPILER_TARGETS];
  }

  supports(target) {
    return COMPILER_TARGETS.includes(target);
  }

  compile(revision, target = 'playwright') {
    if (!this.supports(target)) {
      throw Object.assign(new Error(`Alvo de compilação não suportado: ${target}`), {
        code: 'UNSUPPORTED_COMPILE_TARGET',
      });
    }

    const validation = validateSkillRevision(revision);
    if (!validation.valid) {
      throw Object.assign(new Error(`SkillRevision inválida para compilação: ${validation.reason}`), {
        code: 'INVALID_SKILL_IR',
      });
    }

    const serialized = JSON.stringify(revision);
    if (EXTRA_EXECUTABLE_PATTERNS.some((rx) => rx.test(serialized))) {
      throw Object.assign(new Error('SkillRevision rejeitada por conter padrão executável proibido.'), {
        code: 'INVALID_SKILL_IR',
      });
    }

    for (const step of revision.steps) {
      if (!ALLOWED_IR_STEP_KINDS.includes(step.kind)) {
        throw Object.assign(new Error(`Tipo de etapa fora da allowlist: ${step.kind}`), {
          code: 'INVALID_SKILL_IR',
        });
      }
    }

    if (target === 'playwright') return compileForPlaywright(revision);
    if (target === 'stagehand-descriptor') return compileForStagehandDescriptor(revision);
    if (target === 'puppeteer-replay') return compileForPuppeteerReplay(revision);
    return compileForTeachTemplate(revision);
  }
}
