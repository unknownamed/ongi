import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createContentStore } from './content-store.js';
import { createRecordCodec } from './security.js';

export function createStore(path, security, catalog, demo) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, request_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL, created_at TEXT NOT NULL, payload TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      UNIQUE(owner, request_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS records_owner_created ON records(owner, created_at, id);
  `);
  const content = createContentStore(db, catalog, demo);
  const { seal, reveal } = createRecordCodec(security);
  const write = db.prepare('INSERT INTO records(id, owner, request_id, fingerprint, created_at, payload) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner, request_id) DO NOTHING');
  const byRequest = db.prepare('SELECT * FROM records WHERE owner = ? AND request_id = ?');
  const one = db.prepare('SELECT * FROM records WHERE owner = ? AND id = ? AND deleted = 0');
  const listing = db.prepare('SELECT * FROM records WHERE owner = ? AND deleted = 0 ORDER BY created_at DESC, id DESC');
  const listWindow = db.prepare(`
    SELECT * FROM records WHERE owner = ? AND deleted = 0 AND created_at >= ? AND created_at < ?
    ORDER BY created_at DESC, id DESC
  `);
  const deleteOne = db.prepare("UPDATE records SET deleted = 1, payload = '', fingerprint = '' WHERE owner = ? AND id = ? AND deleted = 0");

  return {
    content,
    prior(owner, requestId, fingerprint) {
      const row = byRequest.get(owner, requestId);
      if (!row) return null;
      if (row.deleted || row.fingerprint !== fingerprint) return { conflict: true };
      return { record: reveal(row, owner), created: false };
    },
    create(owner, requestId, fingerprint, data, auditId) {
      const id = randomUUID();
      const timestamp = new Date().toISOString();
      const payload = seal(id, owner, data);
      db.exec('BEGIN IMMEDIATE');
      try {
        const { changes } = write.run(id, owner, requestId, fingerprint, timestamp, payload);
        const result = this.prior(owner, requestId, fingerprint);
        if (changes === 1 && auditId) content.choose(auditId, data.cardId);
        db.exec('COMMIT');
        return { ...result, created: changes === 1 };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    get(owner, id) {
      const row = one.get(owner, id);
      return row ? reveal(row, owner) : null;
    },
    list: owner => listing.all(owner).map(row => reveal(row, owner)),
    listWindow: (owner, start, end) => listWindow.all(owner, start, end).map(row => reveal(row, owner)),
    remove: (owner, id) => deleteOne.run(owner, id).changes === 1,
    close: () => db.close(),
  };
}
