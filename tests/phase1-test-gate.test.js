import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTapSummary, selectTests } from '../scripts/test-phase1.mjs';

const tap = '# tests 2\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
test('homologation gate rejects skips, cancellation, missing summary and failed processes', () => {
  assert.equal(validateTapSummary(tap, 0).ok, true);
  assert.equal(validateTapSummary(tap.replace('# skipped 0', '# skipped 1'), 0).ok, false);
  assert.equal(validateTapSummary(tap.replace('# cancelled 0', '# cancelled 1'), 0).ok, false);
  assert.equal(validateTapSummary(tap.replace('# tests 2', '# tests 3'), 0).ok, false);
  assert.equal(validateTapSummary(tap.replace('# todo 0\n', ''), 0).ok, false);
  assert.equal(validateTapSummary(tap, 1).ok, false);
  assert.equal(validateTapSummary('', 0).ok, false);
});

test('homologation gate requires live browser tests and core suites, not an arbitrary subset', () => {
  const names = ['phase1-router-live.test.js', 'phase1-cdp-live.test.js', 'phase1-local-http.test.js', 'hybrid3-ai.test.js'];
  assert.equal(selectTests(names).length, 4);
  assert.throws(() => selectTests(names.slice(1)), /incompleta/);
  assert.throws(() => selectTests(names, true), /ausente/);
  assert.throws(() => selectTests([...names, 'server.test.js', 'e2e-sales-flow.test.js', 'store.test.js'], true), /ausente/);
  assert.throws(() => selectTests([...names, 'server.test.js', 'e2e-sales-flow.test.js', 'store.test.js', 'extension-live.test.js'], true), /ausente/);
  assert.equal(selectTests([...names, 'server.test.js', 'e2e-sales-flow.test.js', 'store.test.js', 'extension-live.test.js', 'native-dialog-live.test.js','phase2-store-flow.test.js','phase2-edit-browser.test.js'], true).length, 11);
});
