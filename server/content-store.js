import { createRecommendationContent } from './recommendation-content.js';

export function createContentStore(db, seed, demo) {
  const revisions = demo ? 'demo_catalog_revisions' : 'catalog_revisions';
  const auditTable = demo ? 'demo_recommendation_audit' : 'recommendation_audit';
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${revisions} (
      revision INTEGER PRIMARY KEY,
      published INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      note TEXT NOT NULL,
      catalog TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ${auditTable} (
      id TEXT PRIMARY KEY,
      occurred_at INTEGER NOT NULL,
      topic_id TEXT,
      mode TEXT NOT NULL,
      catalog_revision INTEGER NOT NULL,
      card_ids TEXT NOT NULL,
      selection TEXT,
      max_minutes INTEGER,
      indoors_only INTEGER NOT NULL,
      easy_only INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS ${auditTable}_time ON ${auditTable}(occurred_at);
  `);
  const insertSeed = db.prepare(`INSERT OR IGNORE INTO ${revisions} VALUES (1, 1, ?, ?, ?)`);
  const latest = db.prepare(`SELECT * FROM ${revisions} ORDER BY revision DESC LIMIT 1`);
  const published = db.prepare(`SELECT * FROM ${revisions} WHERE published = 1 ORDER BY revision DESC LIMIT 1`);
  const publishedID = db.prepare(`SELECT MAX(revision) AS id FROM ${revisions} WHERE published = 1`);
  const version = db.prepare(`SELECT * FROM ${revisions} WHERE revision = ?`);
  const history = db.prepare(`SELECT revision, published, created_at, note FROM ${revisions} WHERE revision < ? ORDER BY revision DESC LIMIT 50`);
  const append = db.prepare(`
    INSERT INTO ${revisions} (revision, published, created_at, note, catalog)
    SELECT revision + 1, ?, ?, ?, ? FROM ${revisions}
    WHERE revision = (SELECT MAX(revision) FROM ${revisions}) AND revision = ?
    RETURNING *
  `);
  const recommendation = createRecommendationContent(db, demo);
  function transaction(edit) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = edit();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  transaction(() => {
    const seedJson = JSON.stringify(seed);
    insertSeed.run(new Date().toISOString(), '초기 카탈로그', seedJson);
    const current = published.get();
    if (demo && current.catalog !== seedJson) {
      append.get(1, new Date().toISOString(), '기본 시연 콘텐츠 갱신', seedJson, latest.get().revision);
    }
    const publishedRevisions = db.prepare(`SELECT revision FROM ${revisions} WHERE published = 1`);
    for (const { revision } of publishedRevisions.iterate()) {
      if (!recommendation.isIndexed(revision)) recommendation.index(revision, JSON.parse(version.get(revision).catalog));
    }
  });
  const addAudit = db.prepare(`
    INSERT INTO ${auditTable}
    (id, occurred_at, topic_id, mode, catalog_revision, card_ids, max_minutes, indoors_only, easy_only)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
  `);
  const choose = db.prepare(`
    UPDATE ${auditTable} SET selection = ? WHERE id = ? AND selection IS NULL
  `);
  const purge = db.prepare(`DELETE FROM ${auditTable} WHERE occurred_at < ?`);
  const audit = db.prepare(`
    SELECT occurred_at, topic_id, mode, catalog_revision, card_ids, selection, max_minutes, indoors_only, easy_only
    FROM ${auditTable} WHERE occurred_at >= ? ORDER BY occurred_at DESC LIMIT 200
  `);
  const cutoff = () => Date.now() - 30 * 24 * 60 * 60 * 1000;
  purge.run(cutoff());
  let nextPurge = Date.now() + 60_000;
  const describe = ({ revision, published, created_at, note }) =>
    ({ revision, published: Boolean(published), createdAt: created_at, note });
  const detail = row => row ? { ...describe(row), catalog: JSON.parse(row.catalog) } : null;
  return {
    recommendation,
    latest: () => detail(latest.get()),
    published: () => detail(published.get()),
    publishedID: () => publishedID.get().id,
    revision: id => detail(version.get(id)),
    history: before => history.all(before).map(describe),
    write: ({ baseRevision, publish, note, catalog }) => transaction(() => {
      const row = append.get(Number(publish), new Date().toISOString(), note, JSON.stringify(catalog), baseRevision);
      if (row && publish) recommendation.index(row.revision, catalog);
      return detail(row);
    }),
    addAudit({ id, mode, topicId, catalogRevision, cardIds, maxMinutes, indoorsOnly, easyOnly }) {
      const now = Date.now();
      if (now >= nextPurge) {
        purge.run(cutoff());
        nextPurge = now + 60_000;
      }
      addAudit.run(id, now, topicId, mode, catalogRevision, JSON.stringify(cardIds), maxMinutes,
        Number(indoorsOnly), Number(easyOnly));
    },
    choose: (id, cardId) => choose.run(cardId, id),
    audit: () => audit.all(cutoff()).map(row => ({
      occurredAt: new Date(row.occurred_at).toISOString(), topicId: row.topic_id, mode: row.mode,
      catalogRevision: row.catalog_revision, cardIds: JSON.parse(row.card_ids), selectedCardId: row.selection,
      maxMinutes: row.max_minutes, indoorsOnly: Boolean(row.indoors_only), easyOnly: Boolean(row.easy_only),
    })),
  };
}
