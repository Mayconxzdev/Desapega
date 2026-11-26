import { uid } from '../utils.js';

export const SUPPORTED_OBJECTIVES = Object.freeze([
  'publish',
  'editListing',
  'readInbox',
  'sendMessage',
  'updateAvailability',
]);

export const COOPERATION_MODES = Object.freeze([
  'deterministic',
  'sequential',
  'parallel',
  'consultative',
  'consensual',
]);

function normalizeHardwareTier(hardwareProfile = {}) {
  const tierRaw = String(hardwareProfile?.tier || '').toLowerCase();
  const ramGb = Number(hardwareProfile?.ramGb ?? hardwareProfile?.totalRamGb);
  if (
    tierRaw === 'low' ||
    tierRaw === 'low-ram' ||
    hardwareProfile?.lowMemoryProfile === true ||
    hardwareProfile?.lowRamDevice === true ||
    (Number.isFinite(ramGb) && ramGb > 0 && ramGb <= 8)
  ) {
    return 'low';
  }
  if (tierRaw === 'high' || tierRaw === 'heavy' || (Number.isFinite(ramGb) && ramGb >= 16)) {
    return 'high';
  }
  return 'medium';
}

function buildBudgetForTier(tier) {
  if (tier === 'low') {
    return {
      tier: 'low',
      maxParallelObservers: 1,
      maxAiCalls: 0,
      allowLocalVlm: false,
      budgetMs: 10_000,
      maxConcurrentBrowsers: 1,
    };
  }
  if (tier === 'high') {
    return {
      tier: 'high',
      maxParallelObservers: 3,
      maxAiCalls: 2,
      allowLocalVlm: true,
      budgetMs: 25_000,
      maxConcurrentBrowsers: 2,
    };
  }
  return {
    tier: 'medium',
    maxParallelObservers: 2,
    maxAiCalls: 1,
    allowLocalVlm: false,
    budgetMs: 15_000,
    maxConcurrentBrowsers: 1,
  };
}

function chooseCooperationMode({ objective, knownSkill, budget, capabilities }) {
  if (knownSkill?.qualification?.level === 'qualified') {
    return 'deterministic';
  }
  if (budget.tier === 'low') {
    return 'sequential';
  }
  const availableObservers = Array.isArray(capabilities?.capabilities)
    ? capabilities.capabilities.filter((c) => c.health === 'healthy' && c.modes?.includes('observe')).length
    : 2;
  if (availableObservers < 2 && objective !== 'readInbox') {
    return 'consultative';
  }
  if (objective === 'publish' || objective === 'editListing') {
    return 'consensual';
  }
  if (objective === 'readInbox') {
    return 'parallel';
  }
  return 'consultative';
}

function buildOperationPlan(objective, platform, knownSkill, budget) {
  const basePreconditions = [
    `allowed_domain:${platform}`,
    'no_security_challenge',
    'exclusive_session_lease',
  ];

  if (objective === 'publish') {
    return {
      preconditions: [...basePreconditions, 'product_fields_confirmed', 'homologation_gate_checked'],
      steps: [
        { id: 'pub-1', kind: 'observe', mode: 'observe', role: 'form_context', effectClass: 'read_only', timeoutMs: 4000 },
        { id: 'pub-2', kind: 'fill', mode: 'execute', role: 'product_fields', effectClass: 'local_form_mutation', timeoutMs: 6000 },
        { id: 'pub-3', kind: 'upload', mode: 'execute', role: 'photos', effectClass: 'local_form_mutation', timeoutMs: 8000 },
        { id: 'pub-4', kind: 'request_commit', mode: 'execute', role: 'publish_commit', effectClass: 'external_commit', critical: true, timeoutMs: 10000 },
        { id: 'pub-5', kind: 'verify', mode: 'verify', role: 'listing_readback', effectClass: 'read_only', timeoutMs: 8000 },
      ],
      verificationPlan: {
        mode: 'independent_readback',
        requireIdentityMatch: true,
        requirePostCommitCheck: true,
        checks: ['external_listing_id', 'verified_url', 'displayed_title', 'displayed_price_cents', 'active_state'],
      },
    };
  }

  if (objective === 'editListing') {
    return {
      preconditions: [...basePreconditions, 'listing_identity_known', 'target_price_or_patch_valid'],
      steps: [
        { id: 'edit-1', kind: 'observe', mode: 'observe', role: 'listing_identity', effectClass: 'read_only', timeoutMs: 4000 },
        { id: 'edit-2', kind: 'fill', mode: 'execute', role: 'price_or_fields', effectClass: 'local_form_mutation', timeoutMs: 6000 },
        { id: 'edit-3', kind: 'request_commit', mode: 'execute', role: 'save_listing', effectClass: 'external_commit', critical: true, timeoutMs: 10000 },
        { id: 'edit-4', kind: 'verify', mode: 'verify', role: 'post_reload_price', effectClass: 'read_only', timeoutMs: 8000 },
      ],
      verificationPlan: {
        mode: 'independent_readback',
        requireIdentityMatch: true,
        requirePostCommitCheck: true,
        checks: ['listing_id_match', 'post_reload_displayed_price'],
      },
    };
  }

  if (objective === 'readInbox') {
    return {
      preconditions: [...basePreconditions, 'authenticated_session'],
      steps: [
        { id: 'inbox-1', kind: 'observe', mode: 'observe', role: 'thread_list', effectClass: 'read_only', timeoutMs: 5000 },
        { id: 'inbox-2', kind: 'validate', mode: 'verify', role: 'listing_thread_correlation', effectClass: 'read_only', timeoutMs: 4000 },
        { id: 'inbox-3', kind: 'verify', mode: 'verify', role: 'external_message_dedup', effectClass: 'read_only', timeoutMs: 3000 },
      ],
      verificationPlan: {
        mode: 'independent_readback',
        requireIdentityMatch: true,
        requirePostCommitCheck: false,
        checks: ['thread_external_id', 'listing_product_link', 'message_external_id'],
      },
    };
  }

  if (objective === 'sendMessage') {
    return {
      preconditions: [...basePreconditions, 'thread_identity_verified', 'policy_safe_reply'],
      steps: [
        { id: 'msg-1', kind: 'observe', mode: 'observe', role: 'thread_input', effectClass: 'read_only', timeoutMs: 4000 },
        { id: 'msg-2', kind: 'validate', mode: 'verify', role: 'policy_guard', effectClass: 'read_only', timeoutMs: 2000 },
        { id: 'msg-3', kind: 'request_commit', mode: 'execute', role: 'send_reply', effectClass: 'external_commit', critical: true, timeoutMs: 8000 },
        { id: 'msg-4', kind: 'verify', mode: 'verify', role: 'echo_and_id_check', effectClass: 'read_only', timeoutMs: 6000 },
      ],
      verificationPlan: {
        mode: 'independent_readback',
        requireIdentityMatch: true,
        requirePostCommitCheck: true,
        checks: ['message_echo_present', 'external_message_id_confirmed'],
      },
    };
  }

  // updateAvailability
  return {
    preconditions: [...basePreconditions, 'listing_identity_known', 'sale_or_seller_command_confirmed'],
    steps: [
      { id: 'avail-1', kind: 'observe', mode: 'observe', role: 'listing_status_control', effectClass: 'read_only', timeoutMs: 4000 },
      { id: 'avail-2', kind: 'request_commit', mode: 'execute', role: 'availability_transition', effectClass: 'external_commit', critical: true, timeoutMs: 8000 },
      { id: 'avail-3', kind: 'verify', mode: 'verify', role: 'availability_readback', effectClass: 'read_only', timeoutMs: 6000 },
    ],
    verificationPlan: {
      mode: 'independent_readback',
      requireIdentityMatch: true,
      requirePostCommitCheck: true,
      checks: ['listing_id_match', 'expected_availability_state'],
    },
  };
}

/**
 * Planejador adaptativo de tarefas comerciais (docs/CONTRATOS_E_ARQUITETURA.md §4).
 * Decompõe operações em etapas tipadas com pré-condições, verificação independente
 * e orçamento proporcional ao perfil de hardware detectado.
 */
export class AdaptiveTaskPlanner {
  supportedObjectives() {
    return [...SUPPORTED_OBJECTIVES];
  }

  plan({
    objective,
    platform = 'lab',
    knownSkill = null,
    hardwareProfile = {},
    capabilities = null,
  } = {}) {
    if (!SUPPORTED_OBJECTIVES.includes(objective)) {
      throw new Error(`Objetivo de planejamento não suportado: ${objective}`);
    }
    if (!['olx', 'facebook', 'lab'].includes(platform)) {
      throw new Error(`Plataforma inválida para planejamento: ${platform}`);
    }

    const tier = normalizeHardwareTier(hardwareProfile);
    const budget = buildBudgetForTier(tier);
    const cooperationMode = chooseCooperationMode({ objective, knownSkill, budget, capabilities });
    const spec = buildOperationPlan(objective, platform, knownSkill, budget);

    return {
      planId: `plan-${uid()}`,
      objective,
      platform,
      cooperationMode,
      hardwareTier: tier,
      budget,
      usesKnownSkill: Boolean(knownSkill),
      skillRevision: knownSkill?.revision ?? null,
      skillQualification: knownSkill?.qualification?.level ?? null,
      preconditions: spec.preconditions,
      steps: spec.steps.map((s) => ({
        ...s,
        timeoutMs: Math.min(s.timeoutMs, budget.budgetMs),
      })),
      verificationPlan: spec.verificationPlan,
      createdAt: new Date().toISOString(),
    };
  }
}
