import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { demoCatalog, validateCatalog, validateManagedCatalog } from '../catalog.js';
import { postgresSettings } from './config.js';
import { inTransaction, lockScope, openPostgres } from './db.js';
import { indexCatalog, seedCatalog } from './store.js';

export const installSchema = async pool => {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await inTransaction(pool, async db => {
    await lockScope(db, 'ongi-migration', 'schema');
    await db.query(schema);
  });
};

export async function importSqlite(pool, scope, demo, path) {
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    const revisionTable = demo ? 'demo_catalog_revisions' : 'catalog_revisions';
    const auditTable = demo ? 'demo_recommendation_audit' : 'recommendation_audit';
    const revisions = source.prepare(`SELECT * FROM ${revisionTable} ORDER BY revision`).all();
    if (!revisions.some(row => row.published)) throw new Error('SQLite has no published catalog for the chosen mode');

    await inTransaction(pool, async db => {
      await lockScope(db, 'ongi-catalog', scope);
      const existing = await db.query(`SELECT EXISTS(SELECT 1 FROM ongi_catalog_revisions WHERE scope=$1)
        OR EXISTS(SELECT 1 FROM ongi_records WHERE scope=$1) AS present`, [scope]);
      if (existing.rows[0].present) throw new Error('Copy requires a fresh ONGI_DATABASE_NAMESPACE');

      for (const row of revisions) {
        const catalog = JSON.parse(row.catalog);
        if (demo) validateCatalog(catalog, true);
        else validateManagedCatalog(catalog, Boolean(row.published));
        await db.query('INSERT INTO ongi_catalog_revisions VALUES ($1,$2,$3,$4,$5,$6)',
          [scope, row.revision, Boolean(row.published), row.created_at, row.note, catalog]);
        if (row.published) await indexCatalog(db, scope, row.revision, catalog, demo);
      }
      for (const row of source.prepare('SELECT * FROM records').iterate()) {
        await db.query('INSERT INTO ongi_records VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [scope, row.id, row.owner, row.request_id, row.fingerprint, row.created_at, row.payload, Boolean(row.deleted)]);
      }
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      for (const row of source.prepare(`SELECT * FROM ${auditTable} WHERE occurred_at >= ?`).iterate(cutoff)) {
        await db.query('INSERT INTO ongi_audit VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [scope, row.id, row.occurred_at, row.topic_id, row.mode, row.catalog_revision, row.card_ids,
            row.selection, row.max_minutes, Boolean(row.indoors_only), Boolean(row.easy_only)]);
      }
    });
  } finally {
    source.close();
  }
}

export async function migrate(env, sqlitePath) {
  const settings = postgresSettings(env);
  const pool = openPostgres(settings.connectionString);
  try {
    await installSchema(pool);
    if (sqlitePath) {
      await importSqlite(pool, settings.scope, settings.demo, sqlitePath);
      return;
    }
    if (!settings.demo && !env.ONGI_CATALOG_PATH) {
      const existing = await pool.query('SELECT 1 FROM ongi_catalog_revisions WHERE scope=$1 AND published LIMIT 1', [settings.scope]);
      if (existing.rowCount) return;
      throw new Error('A fresh service namespace requires ONGI_CATALOG_PATH or a SQLite import');
    }
    const catalog = settings.demo ? demoCatalog : JSON.parse(await readFile(env.ONGI_CATALOG_PATH, 'utf8'));
    if (settings.demo) validateCatalog(catalog, true);
    else validateManagedCatalog(catalog, true);
    await seedCatalog(pool, settings.scope, catalog, settings.demo);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [flag, source] = process.argv.slice(2);
  if (flag && (flag !== '--from-sqlite' || !source || process.argv.length !== 4)) {
    console.error('Usage: npm run db:migrate -- [--from-sqlite path]');
    process.exitCode = 1;
  } else {
    try {
      await migrate(process.env, source);
      console.log('PostgreSQL schema and catalog ready.');
    } catch (error) {
      // Driver error details may include host names or values from stored data.
      console.error(error.code ? `PostgreSQL migration failed (${error.code}).` : error.message);
      process.exitCode = 1;
    }
  }
}
