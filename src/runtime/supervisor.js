// Cooperative supervisor: never starts a replacement while an operation may still mutate state.
export class RuntimeSupervisor {
  constructor({ clock = Date.now, audit = () => {}, stallMs = 120_000 } = {}) {
    this.clock = clock;
    this.audit = audit;
    this.stallMs = stallMs;
    this.active = null;
    this.closed = false;
    this.last = null;
    this.failures = 0;
    this.stallReported = false;
  }
  report(event, details) {
    try { this.audit(event, details); } catch { /* diagnostics must not interrupt work */ }
  }
  status() {
    const elapsedMs = this.active ? Math.max(0, this.clock() - this.active.startedAt) : 0;
    const stalled = Boolean(this.active && elapsedMs >= this.stallMs);
    if (stalled && !this.stallReported) {
      this.stallReported = true;
      this.report('supervisor.stalled', { task: this.active.name, elapsedMs });
    }
    return { running: Boolean(this.active), task: this.active?.name ?? null, elapsedMs, stalled, failures: this.failures, last: this.last, closed: this.closed };
  }
  async run(name, task) {
    if (this.closed || this.active) return { accepted: false };
    const startedAt = this.clock();
    const entry = { name, startedAt, promise: null };
    this.active = entry;
    this.stallReported = false;
    entry.promise = Promise.resolve().then(task);
    try {
      const value = await entry.promise;
      this.failures = 0;
      this.last = { task: name, status: 'ok', elapsedMs: this.clock() - startedAt };
      return { accepted: true, value };
    } catch (error) {
      this.failures++;
      this.last = { task: name, status: 'failed', elapsedMs: this.clock() - startedAt };
      this.report('supervisor.task_failed', { task: name, failures: this.failures });
      throw error;
    } finally {
      this.active = null;
    }
  }
  async close() {
    this.closed = true;
    if (this.active) await this.active.promise.catch(() => {});
  }
}
