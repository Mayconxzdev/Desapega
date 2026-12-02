import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function backupBeforeMigration(store, version) {
  if (store.memory) return;
  const dir = path.join(store.dataDir, 'migration-backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'before-v' + version + '-' + randomUUID() + '.sqlite');
  store.db.prepare('VACUUM INTO ?').run(file);
  const backup = new DatabaseSync(file, { readOnly: true });
  try {
    if (backup.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
        !backup.prepare('SELECT 1 FROM schema_migrations WHERE version=?').get(version - 1)) {
      throw new Error('Cópia pré-migração v' + version + ' não passou na verificação.');
    }
  } finally {
    backup.close();
  }
  if (process.platform !== 'win32') fs.chmodSync(file, 0o600);
}
