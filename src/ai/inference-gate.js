// One local inference at a time; overload returns an explicit fallback instead of unbounded queues.
export class InferenceGate {
  constructor({ maxQueued = 4 } = {}) {
    this.maxQueued = maxQueued;
    this.busy = false;
    this.waiting = [];
  }
  status() { return { busy: this.busy, queued: this.waiting.length }; }
  acquire(waitMs = 2500) {
    if (!this.busy) { this.busy = true; return Promise.resolve(this.releaseHandle()); }
    if (this.waiting.length >= this.maxQueued || waitMs <= 0) return Promise.resolve(null);
    return new Promise(resolve => {
      const entry = { resolve, timer: null };
      entry.timer = setTimeout(() => {
        this.waiting = this.waiting.filter(x => x !== entry);
        resolve(null);
      }, Math.min(10000, waitMs));
      this.waiting.push(entry);
    });
  }
  releaseHandle() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) { clearTimeout(next.timer); next.resolve(this.releaseHandle()); }
      else this.busy = false;
    };
  }
}
