import { backupBeforeMigration } from './migration-backup.js';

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
  if (backupExisting) backupBeforeMigration(store, 7);
  store.transaction(() => {
    if (store.db.prepare('SELECT 1 FROM schema_migrations WHERE version=7').get()) return;
    store.db.exec(schema);
    store.db.prepare('INSERT INTO schema_migrations (version,name,applied_at) VALUES (?,?,?)')
      .run(7, 'cloud_quota_and_reservations', new Date().toISOString());
  });
}
