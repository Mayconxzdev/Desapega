import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RECORDER_SCRIPT } from '../src/browser/recorder-script.js';
import { parameterizeSteps } from '../src/browser/replay.js';
import { TeachService } from '../src/browser/teach-service.js';
import { CAPABILITIES, HybridAutomationEngine, chooseExecutor } from '../src/automation/router.js';
import { Store } from '../src/store.js';

test('Gate C.2–C.3: IR v2 com coalescência, contenteditable/div/span e persistência de versões em SQLite', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-gate-c-'));
  const store = new Store(dir);

  try {
    // 1. RECORDER_SCRIPT captura contenteditable, role="textbox" e div/span interativos
    assert.match(RECORDER_SCRIPT, /contenteditable/);
    assert.match(RECORDER_SCRIPT, /div\[tabindex\]/);
    assert.match(RECORDER_SCRIPT, /span\[tabindex\]/);

    // 2. Coalescência de eventos `fill` consecutivos + estrutura IR v2
    const raw = [
      { kind: 'fill', selector: { css: '#t', label: 'Título' }, url: 'http://127.0.0.1:4177/lab', at: '1' },
      { kind: 'fill', selector: { css: '#t', label: 'Título' }, url: 'http://127.0.0.1:4177/lab', at: '2' },
      { kind: 'click', selector: { css: '#pub', name: 'Publicar' }, critical: true, url: 'http://127.0.0.1:4177/lab', at: '3' },
    ];
    const irSteps = parameterizeSteps(raw);
    assert.equal(irSteps.length, 2);
    assert.equal(irSteps[0].irVersion, 2);
    assert.deepEqual(irSteps[0].params, { key: 'title', template: '{{title}}' });
    assert.equal(irSteps[0].preconditions.requireAllowedDomain, true);
    assert.equal(irSteps[0].recovery.strategy, 'deterministic->semantic->visual');

    // 3. Persistência de versões em SQLite `Store` entre instâncias de TeachService
    const run = store.createTeachRun('lab', 'publish');
    const skill = store.finishTeachRun(run.id, irSteps);

    const teach1 = new TeachService(store, { dataDir: dir, ramGb: 8 });
    const v2 = teach1.editStep(skill, 0, { selector: { css: '#title-fixed' } }, 'Fix seletor');
    assert.equal(v2.version, 2);

    // Nova instância de TeachService carrega histórico do SQLite e faz rollback
    const teach2 = new TeachService(store, { dataDir: dir, ramGb: 8 });
    const versions = teach2.listVersions(skill.id);
    assert.equal(versions.length, 2);

    const v3 = teach2.rollbackSkill(skill.id, 1);
    assert.equal(v3.version, 3);
    assert.equal(v3.restoredFromVersion, 1);
    assert.equal(v3.steps[0].selector.css, '#t');

    // 4. Perfil 8 GB RAM e alinhamento de CAPABILITIES / chooseExecutor
    const engine8gb = new HybridAutomationEngine({ config: { dataDir: dir, ramGb: 8 } });
    assert.equal(engine8gb.lowMemoryProfile, true);
    assert.equal(engine8gb.hardwareProfile.maxConcurrentBrowsers, 1);
    assert.equal(CAPABILITIES.visual, 'conditional-local-vision-model');
    assert.equal(chooseExecutor({ domMatches: 0 }).available, false);
    assert.equal(chooseExecutor({ domMatches: 0, visualReady: true }).available, true);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
