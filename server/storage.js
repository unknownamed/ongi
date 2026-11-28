import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createContentStore } from './content-store.js';

export function createSecurity(secret) {
  const key = purpose => createHmac('sha256', secret).update(purpose).digest();
  const sign = (purpose, value) => createHmac('sha256', key(purpose)).update(value).digest('base64url');
  const pack = (purpose, data, ttlSeconds) => {
    const value = Buffer.from(JSON.stringify({ ...data, expires: Date.now() + ttlSeconds * 1000 })).toString('base64url');
    return `${value}.${sign(purpose, value)}`;
  };
  const unpack = (purpose, token) => {
    if (typeof token !== 'string' || token.length > 2048 || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null;
    const [value, signature] = token.split('.');
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(purpose, value)))) return null;
    try {
      const data = JSON.parse(Buffer.from(value, 'base64url'));
      return data.expires > Date.now() ? data : null;
    } catch {
      return null;
    }
  };
  return { pack, unpack, sign, key };
}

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
  const encKey = security.key('records-encryption');
  function seal(id, owner, data) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encKey, iv);
    cipher.setAAD(Buffer.from(`${id}:${owner}`));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
  }
  function reveal(row, owner) {
    const bytes = Buffer.from(row.payload, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', encKey, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(`${row.id}:${owner}`));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const decoded = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    return { id: row.id, createdAt: row.created_at, ...JSON.parse(decoded) };
  }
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
