import path from 'node:path';
import fs from 'node:fs';
import { RECORDER_SCRIPT } from './recorder-script.js';
import { getPlatform, isAllowedUrl } from '../platforms/registry.js';
import { parameterizeSteps, replaySteps } from './replay.js';
import { HybridAutomationEngine, SessionLock } from '../automation/router.js';

/**
 * Serviço de Ensino por Demonstração (Teach Studio).
 * Gerencia gravação segura, parametrização em templates, revisão, teste (dry-run),
 * reprodução, edição de passo único, versionamento e rollback de habilidades.
 */
export class TeachService {
  constructor(store, config = {}, { engine = null } = {}) {
    this.store = store;
    this.config = config;
    this.sessions = new Map();
    this.lock = engine?.lock ?? new SessionLock();
    this.engine = engine ?? new HybridAutomationEngine({ config, lock: this.lock, store });
    this.versionHistory = new Map();
  }

  async browserModule() {
    return this.engine.loadPlaywright();
  }

  async launch(platform) {
    const { context } = await this.engine.launchPersistentContext(platform, {
      headless: false,
      viewport: { width: 1200, height: 850 },
      acceptDownloads: false,
    });
    return context;
  }

  /**
   * Inicia uma sessão de gravação na plataforma alvo.
   * @param {string} platform
   * @param {string} [operation='publish']
   */
  async start(platform, operation = 'publish') {
    const info = getPlatform(platform);
    const release = this.lock.acquire(platform);
    let context;
    try {
      context = await this.launch(platform);
      const run = this.store.createTeachRun(platform, operation);
      const steps = [];
      await context.exposeBinding('__desapegaRecord', (source, msg) => {
        if (!msg || !isAllowedUrl(platform, msg.url) || !isAllowedUrl(platform, source.frame.url())) {
          return;
        }
        if (!['click', 'fill', 'select', 'upload'].includes(msg.kind)) return;
        if (!msg.selector || steps.length >= 500) return;
        steps.push({
          kind: msg.kind,
          selector: msg.selector,
          input: msg.input ?? null,
          template: msg.template ?? (msg.input ? `{{${msg.input}}}` : null),
          critical: !!msg.critical,
          url: msg.url,
          at: msg.at,
        });
      });
      await context.addInitScript({ content: RECORDER_SCRIPT });
      const page = context.pages()[0] ?? (await context.newPage());
      const url = platform === 'lab' ? `http://127.0.0.1:${this.config.port}/lab` : info.homepage;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      this.sessions.set(run.id, { context, steps, release, platform, operation });
      return { runId: run.id, platform, operation, url };
    } catch (e) {
      if (context) await context.close().catch(() => {});
      release();
      throw e;
    }
  }

  /**
   * Finaliza a gravação, parametriza os passos capturados e salva a nova habilidade.
   * @param {string} runId
   */
  async stop(runId) {
    const s = this.sessions.get(runId);
    if (!s) throw new Error('Sessão de ensino não está ativa neste processo.');
    try {
      const steps = parameterizeSteps(s.steps);
      const skill = this.store.finishTeachRun(runId, steps);
      this.#recordVersionSnapshot(skill, 'Gravação inicial parametrizada');
      return { skill, stepsRecorded: steps.length };
    } finally {
      this.sessions.delete(runId);
      await s.context.close().catch(() => {});
      s.release();
    }
  }

  active() {
    return [...this.sessions.entries()].map(([runId, s]) => ({
      runId,
      platform: s.platform,
      stepsRecorded: s.steps.length,
    }));
  }

  /**
   * Converte passos brutos em templates parametrizados (`{{title}}`, `{{price}}`, etc.).
   * @param {Array<object>} steps
   */
  parameterizeSteps(steps) {
    return parameterizeSteps(steps);
  }

  /**
   * Marca uma habilidade como revisada e pronta para testes/reprodução.
   * @param {string} skillId
   */
  reviewSkill(skillId) {
    if (typeof this.store?.reviewSkill === 'function') {
      return this.store.reviewSkill(skillId);
    }
    const skill = this.#resolveSkill(skillId);
    skill.status = 'reviewed';
    skill.updatedAt = new Date().toISOString();
    return skill;
  }

  /**
   * Executa um teste (dry-run por padrão) validando parâmetros e localizadores da habilidade.
   * @param {string|object} skillOrId
   * @param {object} [params]
   * @param {object} [options]
   */
  async testSkill(skillOrId, params = {}, { page = null, dryRun = true } = {}) {
    const skill = this.#resolveSkill(skillOrId);
    if (!skill.steps?.length) throw new Error('Habilidade vazia não pode ser testada.');

    if (page) {
      return replaySteps(page, {
        platform: skill.platform,
        steps: skill.steps,
        params,
        dryRun,
        engine: this.engine,
      });
    }

    if (skill.platform !== 'lab') {
      throw new Error('Teste sem página injetada só está habilitado automaticamente para o laboratório.');
    }

    const { result } = await this.engine.withSession('lab', async ({ page: labPage }) => {
      await labPage.goto(`http://127.0.0.1:${this.config.port}/lab`, {
        waitUntil: 'domcontentloaded',
      });
      return replaySteps(labPage, {
        platform: 'lab',
        steps: skill.steps,
        params,
        dryRun,
        engine: this.engine,
      });
    });
    return result;
  }

  /**
   * Edita/corrige um único passo da habilidade e cria uma nova versão preservando o histórico.
   * @param {string|object} skillOrId
   * @param {number} stepIndex
   * @param {object} patch
   * @param {string} [note]
   */
  editStep(skillOrId, stepIndex, patch = {}, note = 'Correção de passo único') {
    const skill = this.#resolveSkill(skillOrId);
    if (!Array.isArray(skill.steps) || stepIndex < 0 || stepIndex >= skill.steps.length) {
      throw new Error(`Índice de passo inválido: ${stepIndex}`);
    }
    const updatedSteps = skill.steps.map((step, idx) => {
      if (idx !== stepIndex) return step;
      return {
        ...step,
        ...patch,
        selector: patch.selector ? { ...step.selector, ...patch.selector } : step.selector,
      };
    });
    return this.versionSkill(skill, updatedSteps, note);
  }

  /**
   * Cria uma nova versão da habilidade mantendo histórico para rollback.
   * @param {string|object} skillOrId
   * @param {Array<object>} newSteps
   * @param {string} [note]
   */
  versionSkill(skillOrId, newSteps, note = 'Nova versão') {
    const skill = this.#resolveSkill(skillOrId);
    this.#recordVersionSnapshot(skill, 'Snapshot anterior à atualização');

    const parameterized = parameterizeSteps(newSteps);
    if (!parameterized.length) {
      throw new Error('Nova versão não possui passos válidos.');
    }

    const nextVersion = (Number(skill.version) || 1) + 1;
    const nowIso = new Date().toISOString();
    const updated = {
      ...skill,
      version: nextVersion,
      steps: parameterized,
      updatedAt: nowIso,
    };

    this.#persistSkillUpdate(updated);
    this.#recordVersionSnapshot(updated, note);
    return updated;
  }

  /**
   * Lista todas as versões conhecidas de uma habilidade.
   * @param {string|object} skillOrId
   */
  listVersions(skillOrId) {
    const skill = this.#resolveSkill(skillOrId);
    const list = this.#loadVersionHistory(skill.id);
    return [...list];
  }

  /**
   * Restaura uma habilidade para uma versão anterior registrada no histórico.
   * @param {string|object} skillOrId
   * @param {number} targetVersion
   */
  rollbackSkill(skillOrId, targetVersion) {
    const skill = this.#resolveSkill(skillOrId);
    const versions = this.#loadVersionHistory(skill.id);
    const target = versions.find((v) => v.version === targetVersion);
    if (!target) {
      throw new Error(`Versão ${targetVersion} não encontrada para a habilidade ${skill.id}.`);
    }
    const nowIso = new Date().toISOString();
    const restored = {
      ...skill,
      version: (Number(skill.version) || 1) + 1,
      restoredFromVersion: targetVersion,
      steps: structuredClone(target.steps),
      updatedAt: nowIso,
    };
    this.#persistSkillUpdate(restored);
    this.#recordVersionSnapshot(restored, `Rollback para v${targetVersion}`);
    return restored;
  }

  /**
   * Reproduz uma habilidade revisada no laboratório local com verificação de evidência.
   * @param {object} skill
   * @param {object} [params]
   */
  async replayLab(skill, params = {}) {
    if (skill.platform !== 'lab' || skill.status !== 'reviewed') {
      throw new Error(
        'A reprodução desta versão só está habilitada para habilidades revisadas do laboratório.'
      );
    }
    const { result } = await this.engine.withSession('lab', async ({ page }) => {
      await page.goto(`http://127.0.0.1:${this.config.port}/lab`, {
        waitUntil: 'domcontentloaded',
      });
      const replayResult = await replaySteps(page, {
        platform: 'lab',
        steps: skill.steps,
        params,
        engine: this.engine,
        onSkillHealed: () => this.#persistSkillUpdate(skill),
      });
      const count = await page.locator('#published-result').count();
      const evidence = count ? await page.locator('#published-result').innerText() : null;
      const verified = Boolean(evidence && evidence.startsWith('ANÚNCIO SIMULADO CRIADO:'));
      return {
        ...replayResult,
        status: verified ? 'verified' : 'pending_verification',
        labEvidence: evidence,
        verification: verified ? 'confirmed' : 'missing',
      };
    });
    return result;
  }

  #resolveSkill(skillOrId) {
    if (skillOrId && typeof skillOrId === 'object') return skillOrId;
    const skill = this.store?.getSkill?.(skillOrId);
    if (!skill) throw new Error('Habilidade não encontrada');
    return skill;
  }

  #loadVersionHistory(skillId) {
    let list = this.versionHistory.get(skillId);
    if (!list && typeof this.store?.getSetting === 'function') {
      try {
        const stored = this.store.getSetting(`teach_skill_versions:${skillId}`, null);
        if (Array.isArray(stored)) {
          list = stored;
          this.versionHistory.set(skillId, list);
        }
      } catch {
        // Ignora se settings não existir em store simulado
      }
    }
    return list ?? [];
  }

  #recordVersionSnapshot(skill, note) {
    if (!skill?.id) return;
    const list = [...this.#loadVersionHistory(skill.id)];
    if (!list.some((v) => v.version === skill.version)) {
      list.push({
        version: skill.version ?? 1,
        steps: structuredClone(skill.steps ?? []),
        note,
        savedAt: new Date().toISOString(),
      });
      this.versionHistory.set(skill.id, list);
      if (typeof this.store?.setSetting === 'function') {
        try {
          this.store.setSetting(`teach_skill_versions:${skill.id}`, list);
        } catch {
          // Ignora se settings não existir
        }
      }
    }
  }

  #persistSkillUpdate(skill) {
    if (this.store?.db && typeof this.store.db.prepare === 'function') {
      try {
        this.store.db
          .prepare('UPDATE skills SET version=?, steps=?, updated_at=? WHERE id=?')
          .run(skill.version, JSON.stringify(skill.steps), skill.updatedAt, skill.id);
      } catch {
        // Ignora se a tabela não existir em um store simulado
      }
    }
  }
}
