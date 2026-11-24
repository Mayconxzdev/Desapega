import fs from 'node:fs';
import path from 'node:path';

// PID-specific heartbeat, observed only by the owner of the child process.
// No credentials, buyer data or external destinations are involved.
export class RuntimeHeartbeat {
  constructor({ dataDir, pid = process.pid, intervalMs = 5000, onError = () => {}, shouldPulse = () => true }) {
    this.path = path.join(dataDir, 'runtime-heartbeat-' + pid + '.txt');
    this.tempPath = this.path + '.tmp';
    this.intervalMs = intervalMs;
    this.onError = onError;
    this.shouldPulse = shouldPulse;
    this.timer = null;
    this.sequence = 0;
  }
  pulse() {
    try {
      // The native owner performs the restart; no second worker starts here.
      if (!this.shouldPulse()) return false;
      fs.mkdirSync(path.dirname(this.path),{recursive:true,mode:0o700});
      fs.writeFileSync(this.tempPath,String(++this.sequence),{mode:0o600});
      fs.renameSync(this.tempPath,this.path);
      return true;
    } catch {
      try { this.onError('heartbeat_write_failed'); } catch {}
      return false;
    }
  }
  start() {
    if (this.timer) return;
    this.pulse();
    this.timer = setInterval(()=>this.pulse(),this.intervalMs);
    this.timer.unref?.();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const file of [this.path,this.tempPath]) {
      try { fs.unlinkSync(file); } catch {}
    }
  }
}
