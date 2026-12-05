import { backupBeforeMigration } from './migration-backup.js';

export function applyV8Migration(store, { backupExisting = false } = {}) {
  if (store.db.prepare('SELECT 1 FROM schema_migrations WHERE version=8').get()) return;
  if (backupExisting) backupBeforeMigration(store, 8);
  store.transaction(() => {
    if (store.db.prepare('SELECT 1 FROM schema_migrations WHERE version=8').get()) return;
    store.db.exec(`
      CREATE TABLE sale_signal (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        platform TEXT NOT NULL CHECK(platform IN ('olx','facebook','lab')),
        signals_json TEXT NOT NULL DEFAULT '{}',
        amount_cents INTEGER CHECK(amount_cents > 0),
        score INTEGER NOT NULL DEFAULT 0 CHECK(score >= 0),
        state TEXT NOT NULL CHECK(state IN ('observing','RESERVED','confirmed','dismissed','reopened')),
        last_buyer_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX sale_signal_open_conversation ON sale_signal(conversation_id)
        WHERE state IN ('observing','RESERVED');
    `);
    store.db.prepare('INSERT INTO schema_migrations (version,name,applied_at) VALUES (?,?,?)')
      .run(8, 'sale_signals', new Date().toISOString());
  });
}
