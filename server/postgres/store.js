import { randomUUID } from 'node:crypto';
import { createRecordCodec } from '../security.js';
import { selectCardRound, selectQuote } from '../recommendation-content.js';
import { inTransaction, lockScope } from './db.js';

const AUDIT_AGE = 30 * 24 * 60 * 60 * 1000;
const revisionFields = 'revision, published, created_at AS "createdAt", note';
const one = async (db, sql, parameters) => (await db.query(sql, parameters)).rows[0] ?? null;

export async function indexCatalog(db, scope, revision, catalog, demo) {
  const cards = catalog.cards.filter(card => demo || card.approved === true);
  const quotes = catalog.quotes.filter(quote => quote?.approved === true && typeof quote.usageTerms === 'string' && quote.usageTerms.trim() &&
    URL.parse(quote.sourceUrl ?? '')?.protocol === 'https:' && quote.text && quote.sourceLabel);
  await db.query(`
    INSERT INTO ongi_cards
    SELECT $1, $2, position, card->>'id', card->>'category', (card->>'minutes')::integer, card->>'location',
      COALESCE(card->>'difficulty', ''), ARRAY(SELECT jsonb_array_elements_text(card->'topicIds')), card
    FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS items(card, position)
  `, [scope, revision, JSON.stringify(cards)]);
  await db.query(`
    INSERT INTO ongi_quotes
    SELECT $1, $2, position, ARRAY(SELECT jsonb_array_elements_text(quote->'topicIds')),
      quote->>'text', quote->>'sourceLabel', quote->>'sourceUrl', quote->>'usageTerms'
    FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS items(quote, position)
  `, [scope, revision, JSON.stringify(quotes)]);
}

export async function seedCatalog(pool, scope, catalog, demo) {
  return inTransaction(pool, async db => {
    await lockScope(db, 'ongi-catalog', scope);
    const old = await one(db, `SELECT revision, catalog = $2::jsonb AS same FROM ongi_catalog_revisions
      WHERE scope = $1 ORDER BY revision DESC LIMIT 1`, [scope, JSON.stringify(catalog)]);
    if (old && (!demo || old.same)) return;
    const revision = (old?.revision ?? 0) + 1;
    await db.query('INSERT INTO ongi_catalog_revisions VALUES ($1,$2,true,$3,$4,$5)',
      [scope, revision, new Date().toISOString(), old ? '기본 시연 콘텐츠 갱신' : '초기 카탈로그', catalog]);
    await indexCatalog(db, scope, revision, catalog, demo);
  });
}

export function createPostgresStore(pool, scope, security, { closePool = false } = {}) {
  const { seal, reveal } = createRecordCodec(security);
  const prior = async (db, owner, requestId, fingerprint) => {
    const row = await one(db, 'SELECT * FROM ongi_records WHERE scope=$1 AND owner=$2 AND request_id=$3', [scope, owner, requestId]);
    if (!row) return null;
    if (row.deleted || row.fingerprint !== fingerprint) return { conflict: true };
    return { record: reveal(row, owner), created: false };
  };
  const choose = (db, id, cardId) =>
    db.query('UPDATE ongi_audit SET selection=$3 WHERE scope=$1 AND id=$2 AND selection IS NULL', [scope, id, cardId]);
  const queryRevision = `SELECT ${revisionFields}, catalog FROM ongi_catalog_revisions WHERE scope=$1`;
  let nextAuditCleanup = 0;
  const content = {
    latest: () => one(pool, queryRevision + ' ORDER BY revision DESC LIMIT 1', [scope]),
    published: () => one(pool, queryRevision + ' AND published ORDER BY revision DESC LIMIT 1', [scope]),
    async publishedID() {
      return (await one(pool, 'SELECT MAX(revision) AS id FROM ongi_catalog_revisions WHERE scope=$1 AND published', [scope])).id;
    },
    revision: id => one(pool, queryRevision + ' AND revision=$2::bigint', [scope, id]),
    async history(before) {
      return (await pool.query(`SELECT ${revisionFields} FROM ongi_catalog_revisions
        WHERE scope=$1 AND revision < $2::bigint ORDER BY revision DESC LIMIT 50`, [scope, before])).rows;
    },
    write: ({ baseRevision, publish, note, catalog }) => inTransaction(pool, async db => {
      await lockScope(db, 'ongi-catalog', scope);
      const current = await one(db, 'SELECT MAX(revision) AS id FROM ongi_catalog_revisions WHERE scope=$1', [scope]);
      if (current.id !== baseRevision) return null;
      const result = await one(db, `INSERT INTO ongi_catalog_revisions VALUES ($1,$2,$3,$4,$5,$6)
        RETURNING ${revisionFields}, catalog`, [scope, baseRevision + 1, publish, new Date().toISOString(), note, catalog]);
      if (publish) await indexCatalog(db, scope, result.revision, catalog, false);
      return result;
    }),
    async addAudit({ id, mode, topicId, catalogRevision, cardIds, maxMinutes, indoorsOnly, easyOnly }) {
      const now = Date.now();
      if (now >= nextAuditCleanup) {
        nextAuditCleanup = now + 60000;
        await pool.query('DELETE FROM ongi_audit WHERE scope=$1 AND occurred_at < $2', [scope, now - AUDIT_AGE]);
      }
      return pool.query(`INSERT INTO ongi_audit
        (scope,id,occurred_at,topic_id,mode,catalog_revision,card_ids,max_minutes,indoors_only,easy_only)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (scope,id) DO NOTHING`,
      [scope, id, now, topicId, mode, catalogRevision, JSON.stringify(cardIds), maxMinutes, indoorsOnly, easyOnly]);
    },
    choose: (id, cardId) => choose(pool, id, cardId),
    async audit() {
      const cutoff = Date.now() - AUDIT_AGE;
      await pool.query('DELETE FROM ongi_audit WHERE scope=$1 AND occurred_at < $2', [scope, cutoff]);
      const { rows } = await pool.query(`SELECT * FROM ongi_audit WHERE scope=$1 AND occurred_at >= $2
        ORDER BY occurred_at DESC LIMIT 200`, [scope, cutoff]);
      return rows.map(row => ({
        occurredAt: new Date(Number(row.occurred_at)).toISOString(), topicId: row.topic_id, mode: row.mode,
        catalogRevision: row.catalog_revision, cardIds: row.card_ids, selectedCardId: row.selection,
        maxMinutes: row.max_minutes, indoorsOnly: row.indoors_only, easyOnly: row.easy_only,
      }));
    },
    recommendation: {
      async findCards(revision, { topicId, maxMinutes, indoorsOnly, easyOnly, restOnly, contextTag }, initialExcluded, round) {
        const { rows } = await pool.query(`SELECT id,category,payload FROM ongi_cards
          WHERE scope=$1 AND revision=$2
            AND (($3::text IS NULL AND cardinality(topics) <> 1) OR $3 = ANY(topics))
            AND ($4::integer IS NULL OR minutes <= $4)
            AND (NOT $5::boolean OR location IN ('실내','어디서나'))
            AND (NOT $6::boolean OR difficulty='easy')
            AND (NOT $7::boolean OR category IN ('rest','sense','interest','notice'))
          ORDER BY CASE WHEN $3 IS NOT NULL AND cardinality(topics)=1 THEN 0 ELSE 1 END, position`,
        [scope, revision, topicId, maxMinutes, indoorsOnly, easyOnly, restOnly]);
        return selectCardRound(rows, initialExcluded, round, row => row.payload, contextTag);
      },
      async findCard(revision, id) {
        return (await one(pool, 'SELECT payload FROM ongi_cards WHERE scope=$1 AND revision=$2 AND id=$3', [scope, revision, id]))?.payload ?? null;
      },
      async findQuote(revision, topicId, vary, allowedQuotes) {
        const { rows } = await pool.query(`SELECT text, source_label AS "sourceLabel", source_url AS "sourceUrl",
          (cardinality(topics)=0) AS "isGlobal" FROM ongi_quotes
          WHERE scope=$1 AND revision=$2 AND (cardinality(topics)=0 OR $3::text = ANY(topics))
          ORDER BY (cardinality(topics)=0), position`, [scope, revision, topicId]);
        return selectQuote(rows, vary, allowedQuotes);
      },
    },
  };
  const list = async (owner, window) => {
    const withWindow = window ? ' AND created_at >= $3 AND created_at < $4' : '';
    const { rows } = await pool.query(`SELECT * FROM ongi_records WHERE scope=$1 AND owner=$2 AND NOT deleted
      ${withWindow} ORDER BY created_at DESC, id DESC`, [scope, owner, ...(window ?? [])]);
    return rows.map(row => reveal(row, owner));
  };
  return {
    content,
    prior: (owner, requestId, fingerprint) => prior(pool, owner, requestId, fingerprint),
    create(owner, requestId, fingerprint, data, auditId) {
      return inTransaction(pool, async db => {
        const id = randomUUID();
        const written = await db.query(`INSERT INTO ongi_records
          (scope,id,owner,request_id,fingerprint,created_at,payload) VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (scope,owner,request_id) DO NOTHING`, [scope, id, owner, requestId, fingerprint,
          new Date().toISOString(), seal(id, owner, data)]);
        const result = await prior(db, owner, requestId, fingerprint);
        if (written.rowCount && auditId) await choose(db, auditId, data.cardId);
        return { ...result, created: Boolean(written.rowCount) };
      });
    },
    async get(owner, id) {
      const row = await one(pool, 'SELECT * FROM ongi_records WHERE scope=$1 AND owner=$2 AND id=$3 AND NOT deleted', [scope, owner, id]);
      return row ? reveal(row, owner) : null;
    },
    list: owner => list(owner),
    listWindow: (owner, start, end) => list(owner, [start, end]),
    remove: (owner, id) => pool.query(`UPDATE ongi_records SET deleted=true, payload='', fingerprint=''
      WHERE scope=$1 AND owner=$2 AND id=$3 AND NOT deleted`, [scope, owner, id]),
    close: () => closePool ? pool.end() : undefined,
  };
}
