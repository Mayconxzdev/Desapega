import test from 'node:test';
import assert from 'node:assert/strict';
import { RuntimeSupervisor } from '../src/runtime/supervisor.js';

test('supervisor refuses concurrent mutations and reports stall once', async () => {
  let now = 0, finish;
  const reports = [];
  const supervisor = new RuntimeSupervisor({ clock: () => now, stallMs: 100, audit: (event) => reports.push(event) });
  const first = supervisor.run('worker', () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  assert.deepEqual(await supervisor.run('manual', () => assert.fail('overlap')), { accepted: false });
  now = 101;
  assert.equal(supervisor.status().stalled, true);
  supervisor.status();
  assert.deepEqual(reports, ['supervisor.stalled']);
  finish(42);
  assert.deepEqual(await first, { accepted: true, value: 42 });
  assert.equal(supervisor.status().running, false);
});

test('supervisor recovers after failure, then drains on shutdown', async () => {
  const supervisor = new RuntimeSupervisor();
  await assert.rejects(supervisor.run('failing', () => { throw new Error('fault'); }), /fault/);
  assert.equal(supervisor.status().failures, 1);
  let finish;
  const task = supervisor.run('next', () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  const closing = supervisor.close();
  assert.deepEqual(await supervisor.run('late', () => assert.fail()), { accepted: false });
  finish();
  await task;
  await closing;
  assert.equal(supervisor.status().failures, 0);
  assert.equal(supervisor.status().closed, true);
});
