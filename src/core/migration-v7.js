import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const schema = `
CREATE TABLE IF NOT EXISTS quota (
  provider TEXT NOT NULL, model TEXT NOT NULL, day TEXT NOT NULL,
  tokens_in INTEGER NOT NULL DEFAULT 0 CHECK(tokens_in >= 0),
  tokens_out INTEGER NOT NULL DEFAULT 0 CHECK(tokens_out >= 0),
  requests INTEGER NOT NULL DEFAULT 0 CHECK(requests >= 0),
  PRIMARY KEY(provider, model, day)
);
CREATE TABLE IF NOT EXISTS quota_reservation (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, day TEXT NOT NULL,
  tokens_in INTEGER NOT NULL CHECK(tokens_in >= 0),
  tokens_out INTEGER NOT NULL CHECK(tokens_out >= 0),
  state TEXT NOT NULL CHECK(state IN ('reserved','settled')),
  created_at TEXT NOT NULL,
  FOREIGN KEY(provider,model,day) REFERENCES quota(provider,model,day)
);
CREATE INDEX IF NOT EXISTS quota_provider_day_idx ON quota(provider,day);
`;

export function applyV7Migration(store, { backupExisting = false } = {}) {
  if (store.db.prepare('SELECT 1 FROM schema_migrations WHERE version=7').get()) return;
  if (backupExisting && !store.memory) {
    const dir = path.join(store.dataDir, 'migration-backups');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'before-v7-' + randomUUID() + '.sqlite');
    store.db.prepare('VACUUM INTO ?').run(file);
    const backup = new DatabaseSync(file, { readOnly: true });
    try {
      if (backup.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
          !backup.prepare('SELECT 1 FROM schema_migrations WHERE version=6').get()) {
        throw new Error('Cópia pré-migração v7 não passou na verificação.');
      }
    } finally { backup.close(); }
    if (process.platform !== 'win32') fs.chmodSync(file, 0o600);
  }
  store.transaction(() => {
    if (store.db.prepare('SELECT 1 FROM schema_migrations WHERE version=7').get()) return;
    store.db.exec(schema);
    store.db.prepare('INSERT INTO schema_migrations (version,name,applied_at) VALUES (?,?,?)')
      .run(7, 'cloud_quota_and_reservations', new Date().toISOString());
  });
}
