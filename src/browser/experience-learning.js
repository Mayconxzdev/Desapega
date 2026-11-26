import { createHash } from 'node:crypto';
import { now, uid } from '../utils.js';
import { FIELD_MEMORY_LABELS } from '../automation/shared-field-memory.js';

export const ALLOWED_IR_STEP_KINDS = Object.freeze([
  'observe',
  'validate',
  'fill',
  'select',
  'upload',
  'transition',
  'request_commit',
  'verify',
]);

export const UNIVERSAL_CONCEPTS = Object.freeze(Object.keys(FIELD_MEMORY_LABELS));

const FORBIDDEN_IR_PATTERNS = [
  /<script\b|javascript:|eval\s*\(|new\s+Function\s*\(/i,
  /bearer\s+[a-z0-9._-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/i,
  /(?:cookie|password|passwd|minpricecents|min_price)/i,
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/,
];

function validateStep(step) {
  if (!step || typeof step !== 'object') return false;
  if (!step.id || typeof step.id !== 'string') return false;
  if (!ALLOWED_IR_STEP_KINDS.includes(step.kind)) return false;
  if (step.inputRef !== null && step.inputRef !== undefined) {
    if (typeof step.inputRef !== 'string' || !/^[a-z0-9_.-]{1,64}$/i.test(step.inputRef)) return false;
  }
  if (!step.targetDescriptor || typeof step.targetDescriptor !== 'object') return false;
  const serialized = JSON.stringify(step);
  if (FORBIDDEN_IR_PATTERNS.some((rx) => rx.test(serialized))) return false;
  return true;
}

/**
 * Valida uma SkillRevision conforme contrato normativo (docs/CONTRATOS_E_ARQUITETURA.md §5).
 */
export function validateSkillRevision(ir) {
  if (!ir || typeof ir !== 'object') return { valid: false, reason: 'IR ausente.' };
  if (!ir.skillId || typeof ir.skillId !== 'string') return { valid: false, reason: 'skillId obrigatório.' };
  if (!Number.isSafeInteger(ir.revision) || ir.revision < 1) return { valid: false, reason: 'revision inválido.' };
  if (!['olx', 'facebook', 'lab'].includes(ir.platform)) return { valid: false, reason: 'platform inválida.' };
  if (!ir.operation || typeof ir.operation !== 'string') return { valid: false, reason: 'operation obrigatória.' };
  if (!Array.isArray(ir.steps) || ir.steps.length === 0) return { valid: false, reason: 'steps obrigatórios.' };
  if (!ir.steps.every(validateStep)) return { valid: false, reason: 'Step inválido, fora da allowlist ou contendo dado proibido.' };
  const serialized = JSON.stringify(ir);
  if (FORBIDDEN_IR_PATTERNS.some((rx) => rx.test(serialized))) {
    return { valid: false, reason: 'IR contém payload executável ou dado sensível proibido.' };
  }
  return { valid: true, reason: null };
}

/**
 * Experience Learning Engine (docs/DESAPEGA.md §7, docs/CONTRATOS_E_ARQUITETURA.md §5).
 *
 * Responsável por:
 * - Converter experiências verificadas em SkillRevisions candidatas parametrizadas (sem valores literais);
 * - Qualificar candidatos por evidência positiva + negativa (variações) antes de promover;
 * - Versionar revisões com rollback seguro e quarentena em drift/regressão;
 * - Transferir conceitos semânticos universais entre plataformas (cross-platform), exigindo
 *   revalidação independente na plataforma de destino antes da promoção.
 */
export class ExperienceLearningEngine {
  constructor({ operationalMemory, clock = Date.now } = {}) {
    this.memory = operationalMemory;
    this.clock = clock;
  }

  _skillKey(platform, operation) {
    return `skill:${platform}:${operation}`;
  }

  _loadHistory(platform, operation) {
    const entry = this.memory.get('procedural', this._skillKey(platform, operation));
    return Array.isArray(entry?.data?.revisions) ? entry.data.revisions : [];
  }

  _saveHistory(platform, operation, revisions) {
    const bounded = revisions.slice(-12);
    this.memory.put('procedural', this._skillKey(platform, operation), { revisions: bounded }, {
      platform,
      tags: ['skill-ir', operation],
    });
    return bounded;
  }

  /**
   * Registra uma experiência verificada (redigida) e gera um candidato SkillRevision parametrizado.
   * Valores específicos de produto (título real, preço real, descrição real) são removidos e
   * substituídos por referências tipadas `inputRef`.
   */
  learnFromExperience({
    platform,
    operation = 'publish',
    provenance = 'cooperative_observation',
    locale = 'pt-BR',
    formSignature = 'default',
    category = null,
    supportedExecutorVersions = ['playwright@1.65.1'],
    observedSteps = [],
    verificationPlan = { requireIndependentReadback: true },
    effectClass = 'external_commit',
    evidenceRefs = [],
  } = {}) {
    if (!['olx', 'facebook', 'lab'].includes(platform)) {
      throw new Error(`Plataforma inválida para aprendizado: ${platform}`);
    }
    if (!Array.isArray(observedSteps) || observedSteps.length === 0) {
      throw new Error('Experiência exige ao menos uma etapa observada.');
    }

    const generalizedSteps = observedSteps.map((raw, index) => {
      const kind = ALLOWED_IR_STEP_KINDS.includes(raw.kind) ? raw.kind : 'observe';
      const inputRef = raw.inputRef || raw.input || null;
      const targetDescriptor = {};
      if (raw.targetDescriptor?.label) targetDescriptor.label = String(raw.targetDescriptor.label);
      if (raw.targetDescriptor?.role) targetDescriptor.role = String(raw.targetDescriptor.role);
      if (raw.targetDescriptor?.name) targetDescriptor.name = String(raw.targetDescriptor.name);
      if (raw.targetDescriptor?.semanticConcept && UNIVERSAL_CONCEPTS.includes(raw.targetDescriptor.semanticConcept)) {
        targetDescriptor.semanticConcept = raw.targetDescriptor.semanticConcept;
      } else if (inputRef && UNIVERSAL_CONCEPTS.includes(inputRef)) {
        targetDescriptor.semanticConcept = inputRef;
      }
      return {
        id: raw.id || `step-${index + 1}`,
        kind,
        inputRef,
        targetDescriptor,
        snapshotConstraints: raw.snapshotConstraints || { sameOrigin: true },
        precondition: raw.precondition || 'page_allowed_and_no_challenge',
        expectedObservation: raw.expectedObservation || (kind === 'request_commit' ? 'independent_listing_verified' : 'field_value_verified'),
        timeout: Number.isFinite(Number(raw.timeout)) ? Number(raw.timeout) : 5000,
        effectClass: kind === 'request_commit' ? 'external_commit' : 'local_form_mutation',
      };
    });

    const history = this._loadHistory(platform, operation);
    const nextRevision = (history.reduce((max, r) => Math.max(max, r.revision || 0), 0)) + 1;
    const activeQualified = history.filter((r) => r.qualification?.level === 'qualified').sort((a, b) => b.revision - a.revision)[0] ?? null;

    const skillId = `${platform}.${operation}.${createHash('sha256').update(`${platform}:${operation}:${formSignature}`).digest('hex').slice(0, 10)}`;
    const candidate = {
      skillId,
      revision: nextRevision,
      schemaVersion: 2,
      provenance,
      platform,
      operation,
      compatibility: {
        locale,
        formSignature,
        category,
        supportedExecutorVersions: [...supportedExecutorVersions],
      },
      inputSchema: generalizedSteps.filter((s) => s.inputRef).map((s) => ({ name: s.inputRef, kind: s.kind })),
      preconditions: ['allowed_domain', 'no_security_challenge', 'authenticated_session'],
      steps: generalizedSteps,
      postconditions: ['independent_verification_passed'],
      verificationPlan,
      effectClass,
      qualification: {
        level: 'candidate',
        evidenceRefs: [...evidenceRefs],
        testSuite: null,
        validUntil: null,
      },
      rollbackRevision: activeQualified?.revision ?? null,
      createdAt: now(),
    };

    const check = validateSkillRevision(candidate);
    if (!check.valid) {
      throw Object.assign(new Error(`SkillRevision rejeitada: ${check.reason}`), { code: 'INVALID_SKILL_IR' });
    }

    this._saveHistory(platform, operation, [...history, candidate]);

    // Registrar conceitos semânticos na memória semântica (sem dados do produto)
    for (const step of generalizedSteps) {
      if (step.targetDescriptor.semanticConcept && step.targetDescriptor.label) {
        this.memory.put('semantic', `concept:${step.targetDescriptor.semanticConcept}:${platform}`, {
          concept: step.targetDescriptor.semanticConcept,
          platform,
          label: step.targetDescriptor.label,
          kind: step.kind,
        }, { platform, tags: ['concept', step.targetDescriptor.semanticConcept] });
      }
    }

    this.memory.put('episodic', `exp:${uid()}`, {
      platform,
      operation,
      skillId,
      revision: nextRevision,
      provenance,
      stepCount: generalizedSteps.length,
      evidenceCount: evidenceRefs.length,
    }, { platform, tags: ['experience', operation] });

    return candidate;
  }

  /**
   * Promove uma revisão candidata para `qualified` somente com evidências positivas e negativas.
   */
  qualifyRevision(platform, operation, revision, { positivePassed = false, negativePassed = false, testSuite = 'fixture', evidenceRefs = [], ttlMs = 30 * 86_400_000 } = {}) {
    if (!positivePassed || !negativePassed) {
      return { promoted: false, reason: 'Qualificação exige evidência positiva e negativa (variações/drift).' };
    }
    if (!Array.isArray(evidenceRefs) || evidenceRefs.length === 0) {
      return { promoted: false, reason: 'Qualificação exige ao menos uma referência de evidência.' };
    }
    const history = this._loadHistory(platform, operation);
    const target = history.find((r) => r.revision === revision);
    if (!target) return { promoted: false, reason: 'Revisão não encontrada.' };
    if (target.qualification?.level === 'quarantined') {
      return { promoted: false, reason: 'Revisão em quarentena não pode ser promovida sem nova experiência.' };
    }

    const updated = history.map((r) => {
      if (r.revision === revision) {
        return {
          ...r,
          qualification: {
            level: 'qualified',
            evidenceRefs: [...new Set([...(r.qualification?.evidenceRefs ?? []), ...evidenceRefs])],
            testSuite,
            qualifiedAt: now(),
            validUntil: new Date(this.clock() + ttlMs).toISOString(),
          },
        };
      }
      if (r.qualification?.level === 'qualified') {
        return {
          ...r,
          qualification: { ...r.qualification, level: 'superseded' },
        };
      }
      return r;
    });

    this._saveHistory(platform, operation, updated);
    return { promoted: true, revision: updated.find((r) => r.revision === revision) };
  }

  /**
   * Marca revisão ativa como `quarantined` por drift/regressão e ativa rollback para última revisão saudável.
   */
  quarantineAndRollback(platform, operation, revision, { reason = 'interface_drift' } = {}) {
    const history = this._loadHistory(platform, operation);
    const target = history.find((r) => r.revision === revision);
    if (!target) return { quarantined: false, rolledBackTo: null };

    const prior = history
      .filter((r) => r.revision < revision && r.qualification?.level === 'superseded')
      .sort((a, b) => b.revision - a.revision)[0] ?? null;

    const updated = history.map((r) => {
      if (r.revision === revision) {
        return {
          ...r,
          qualification: {
            ...r.qualification,
            level: 'quarantined',
            quarantineReason: reason,
            quarantinedAt: now(),
          },
        };
      }
      if (prior && r.revision === prior.revision) {
        return {
          ...r,
          qualification: {
            ...r.qualification,
            level: 'qualified',
            restoredByRollbackAt: now(),
          },
        };
      }
      return r;
    });

    this._saveHistory(platform, operation, updated);
    this.memory.put('recovery', `drift:${platform}:${operation}:rev${revision}`, {
      platform,
      operation,
      quarantinedRevision: revision,
      rolledBackTo: prior?.revision ?? null,
      reason,
    }, { platform, tags: ['drift', 'rollback'] });

    return {
      quarantined: true,
      rolledBackTo: prior ? updated.find((r) => r.revision === prior.revision) : null,
    };
  }

  getActiveQualified(platform, operation) {
    const history = this._loadHistory(platform, operation);
    return history
      .filter((r) => r.qualification?.level === 'qualified')
      .sort((a, b) => b.revision - a.revision)[0] ?? null;
  }

  listRevisions(platform, operation) {
    return this._loadHistory(platform, operation);
  }

  /**
   * Registra execução medida (determinística vs recuperação adaptativa) no domínio `performance`.
   */
  recordExecution({ platform = 'unknown', operation = 'publish', deterministic = true } = {}) {
    const key = `exec:${platform}:${operation}`;
    const existing = this.memory.get('performance', key)?.data ?? {
      deterministicHits: 0,
      adaptiveFallbacks: 0,
      totalExecutions: 0,
    };
    const next = {
      deterministicHits: Number(existing.deterministicHits || 0) + (deterministic ? 1 : 0),
      adaptiveFallbacks: Number(existing.adaptiveFallbacks || 0) + (deterministic ? 0 : 1),
      totalExecutions: Number(existing.totalExecutions || 0) + 1,
      lastAt: now(),
    };
    this.memory.put('performance', key, next, { platform, tags: ['execution-metric', operation] });
    return next;
  }

  /**
   * Restaura a revisão saudável anterior para `(platform, operation)`, colocando a revisão atual em quarentena.
   */
  rollback(platform, operation, { reason = 'manual_rollback', targetRevision = null } = {}) {
    const history = this._loadHistory(platform, operation);
    if (!history.length) {
      throw new Error(`Nenhuma revisão encontrada para rollback (${platform}/${operation}).`);
    }

    const active =
      history.filter((r) => r.qualification?.level === 'qualified').sort((a, b) => b.revision - a.revision)[0] ??
      history[history.length - 1];

    const prior =
      targetRevision !== null && targetRevision !== undefined
        ? history.find((r) => r.revision === Number(targetRevision) && r.qualification?.level !== 'quarantined')
        : history
            .filter((r) => r.revision < active.revision && r.qualification?.level !== 'quarantined')
            .sort((a, b) => b.revision - a.revision)[0] ?? null;

    if (!prior) {
      throw new Error(`Nenhuma revisão anterior saudável disponível para rollback (${platform}/${operation}).`);
    }

    const updated = history.map((r) => {
      if (r.revision === active.revision && r.revision !== prior.revision) {
        return {
          ...r,
          qualification: {
            ...r.qualification,
            level: 'quarantined',
            quarantineReason: reason,
            quarantinedAt: now(),
          },
        };
      }
      if (r.revision === prior.revision) {
        return {
          ...r,
          qualification: {
            ...r.qualification,
            level: 'qualified',
            restoredByRollbackAt: now(),
            rollbackReason: reason,
          },
        };
      }
      return r;
    });

    this._saveHistory(platform, operation, updated);
    this.memory.put(
      'recovery',
      `drift:${platform}:${operation}:rev${active.revision}`,
      {
        platform,
        operation,
        quarantinedRevision: active.revision,
        rolledBackTo: prior.revision,
        reason,
      },
      { platform, tags: ['drift', 'rollback'] }
    );

    return updated.find((r) => r.revision === prior.revision);
  }

  /**
   * Retorna resumo seguro (sem dados sensíveis) das skills aprendidas e taxa medida de reuso determinístico.
   */
  status() {
    const entries = this.memory.list('procedural').filter((e) => e.key.startsWith('skill:'));
    const perfEntries = this.memory.list('performance').filter((e) => e.key.startsWith('exec:'));
    const perfByOp = new Map(perfEntries.map((e) => [e.key.replace(/^exec:/, ''), e.data]));

    let qualifiedCount = 0;
    let candidateCount = 0;
    let quarantinedCount = 0;
    let totalDet = 0;
    let totalExec = 0;

    for (const p of perfEntries) {
      totalDet += Number(p.data?.deterministicHits || 0);
      totalExec += Number(p.data?.totalExecutions || 0);
    }

    const skills = entries.map((entry) => {
      const revisions = Array.isArray(entry.data?.revisions) ? entry.data.revisions : [];
      const activeQualified =
        revisions.filter((r) => r.qualification?.level === 'qualified').sort((a, b) => b.revision - a.revision)[0] ??
        null;
      const latest = revisions[revisions.length - 1] ?? null;
      const effective = activeQualified ?? latest;
      const status = effective?.qualification?.level ?? 'unknown';

      if (status === 'qualified') qualifiedCount += 1;
      else if (status === 'candidate' || status === 'cross_platform_candidate') candidateCount += 1;
      else if (status === 'quarantined') quarantinedCount += 1;

      const platform = effective?.platform || entry.platform || 'unknown';
      const operation = effective?.operation || entry.key.split(':')[2] || 'unknown';
      const perf = perfByOp.get(`${platform}:${operation}`) ?? {};

      return {
        skillId: effective?.skillId ?? entry.key,
        platform,
        operation,
        status,
        activeRevision: activeQualified?.revision ?? null,
        latestRevision: latest?.revision ?? null,
        revisionCount: revisions.length,
        stepCount: Array.isArray(effective?.steps) ? effective.steps.length : 0,
        provenance: effective?.provenance ?? null,
        rollbackRevision: effective?.rollbackRevision ?? null,
        updatedAt: entry.updatedAt,
        deterministicHits: Number(perf.deterministicHits || 0),
        adaptiveFallbacks: Number(perf.adaptiveFallbacks || 0),
      };
    });

    return {
      totalSkills: skills.length,
      qualifiedCount,
      candidateCount,
      quarantinedCount,
      deterministicReuseRate: totalExec > 0 ? Number((totalDet / totalExec).toFixed(4)) : 0,
      skills,
    };
  }

  /**
   * Aprendizado cruzado (Gate A07 / ilustracoes/14-aprendizado-cruzado.svg):
   * Transfere conceitos semânticos universais de `sourcePlatform` para `targetPlatform`,
   * gerando um candidato `cross_platform_candidate` que EXIGE revalidação independente
   * na plataforma de destino antes de poder ser promovido.
   */
  proposeCrossPlatformTransfer(sourcePlatform, targetPlatform, operation = 'publish') {
    if (sourcePlatform === targetPlatform) {
      throw new Error('Transferência cruzada requer plataformas distintas.');
    }
    const sourceActive = this.getActiveQualified(sourcePlatform, operation);
    if (!sourceActive) {
      return { created: false, reason: `Nenhuma revisão qualificada em ${sourcePlatform} para ${operation}.` };
    }

    const transferableSteps = sourceActive.steps
      .filter((s) => s.kind === 'request_commit' || (s.targetDescriptor?.semanticConcept && UNIVERSAL_CONCEPTS.includes(s.targetDescriptor.semanticConcept)))
      .map((s) => ({
        ...s,
        // Remove rótulos/seletores específicos da plataforma de origem; preserva apenas o conceito universal
        targetDescriptor: s.kind === 'request_commit'
          ? { role: 'button' }
          : { semanticConcept: s.targetDescriptor.semanticConcept, candidateLabels: FIELD_MEMORY_LABELS[s.targetDescriptor.semanticConcept] },
      }));

    const candidate = this.learnFromExperience({
      platform: targetPlatform,
      operation,
      provenance: `cross_platform:${sourcePlatform}:rev${sourceActive.revision}`,
      locale: sourceActive.compatibility?.locale || 'pt-BR',
      formSignature: `cross_platform_from_${sourcePlatform}`,
      observedSteps: transferableSteps,
      verificationPlan: {
        requireIndependentReadback: true,
        requireTargetPlatformRevalidation: true,
      },
      evidenceRefs: [`source:${sourcePlatform}:rev${sourceActive.revision}`],
    });

    // Marca explicitamente como candidato cruzado (não promovido!)
    const history = this._loadHistory(targetPlatform, operation);
    const marked = history.map((r) =>
      r.revision === candidate.revision
        ? {
            ...r,
            qualification: {
              ...r.qualification,
              level: 'cross_platform_candidate',
              requiresTargetRevalidation: true,
            },
          }
        : r,
    );
    this._saveHistory(targetPlatform, operation, marked);
    return {
      created: true,
      candidate: marked.find((r) => r.revision === candidate.revision),
    };
  }
}
