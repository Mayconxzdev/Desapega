import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

export function validateTapSummary(output, status) {
  const values = {};
  for (const match of output.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$/gm)) {
    values[match[1]] = Number(match[2]);
  }
  const complete = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].every(key => Number.isSafeInteger(values[key]));
  return { ...values, ok: status === 0 && complete && values.tests > 0 && values.pass === values.tests && ['fail', 'cancelled', 'skipped', 'todo'].every(key => values[key] === 0) };
}

export function selectTests(names, full = false) {
  const files = names.filter(name => full ? name.endsWith('.test.js') : /^(?:phase1-|v1[-/]).*\.test\.js$/.test(name) || name === 'hybrid3-ai.test.js').sort();
  if (!files.includes('phase1-router-live.test.js') || !files.includes('phase1-cdp-live.test.js') || !files.includes('phase1-local-http.test.js') || !files.includes('hybrid3-ai.test.js')) throw new Error('Suíte de Parte 1 incompleta.');
  if (full && (!files.includes('phase2-store-flow.test.js') || !files.includes('phase2-edit-browser.test.js') || !files.includes('server.test.js') || !files.includes('e2e-sales-flow.test.js') || !files.includes('store.test.js') || !files.includes('extension-live.test.js') || !files.includes('native-dialog-live.test.js'))) throw new Error('Suíte de regressão completa ausente.');
  return files;
}

export function runPhaseOneTests({ full = false } = {}) {
  const testsDir = path.join(root, 'tests');
  const v1 = fs.readdirSync(path.join(testsDir, 'v1')).map(name => 'v1/' + name);
  const files = selectTests([...fs.readdirSync(testsDir), ...v1], full);
  const chromium = process.env.DESAPEGA_CHROMIUM_PATH || require('playwright').chromium.executablePath();
  if (!fs.statSync(chromium, { throwIfNoEntry: false })?.isFile()) throw new Error('Chromium real ausente: instale antes de homologar.');
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=1', ...files.map(file => path.join('tests', file))], {
    cwd: root, encoding: 'utf8', timeout: 30 * 60 * 1000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, DESAPEGA_CHROMIUM_PATH: chromium, DESAPEGA_LIVE_PUBLISHING: 'false' },
  });
  process.stdout.write(run.stdout || '');
  process.stderr.write(run.stderr || '');
  if (run.error) throw run.error;
  const result = validateTapSummary(run.stdout || '', run.status);
  console.log('PHASE1_TEST_GATE=' + JSON.stringify({ ...result, full, files: files.length }));
  if (!result.ok) throw new Error('Homologação recusada: execução incompleta, testes ignorados ou falhas.');
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { runPhaseOneTests({ full: process.argv.includes('--full') }); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
