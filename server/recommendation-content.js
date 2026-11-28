export function createRecommendationContent(db, demo) {
  const cards = demo ? 'demo_action_cards' : 'action_cards';
  const quotes = demo ? 'demo_quotes' : 'quotes';
  const indexed = demo ? 'demo_recommendation_content_revisions' : 'recommendation_content_revisions';

  db.exec(`
    CREATE TABLE IF NOT EXISTS ${cards} (
      revision INTEGER NOT NULL, position INTEGER NOT NULL, id TEXT NOT NULL,
      category TEXT NOT NULL, minutes INTEGER NOT NULL, location TEXT NOT NULL,
      difficulty TEXT NOT NULL, topics TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY (revision, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ${quotes} (
      revision INTEGER NOT NULL, position INTEGER NOT NULL, topics TEXT NOT NULL,
      text TEXT NOT NULL, source_label TEXT NOT NULL, source_url TEXT NOT NULL, usage_terms TEXT NOT NULL,
      PRIMARY KEY (revision, position)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ${indexed} (revision INTEGER PRIMARY KEY) STRICT;
  `);

  const hasRevision = db.prepare(`SELECT revision FROM ${indexed} WHERE revision = ?`);
  const mark = db.prepare(`INSERT INTO ${indexed} VALUES (?)`);
  const addCard = db.prepare(`INSERT INTO ${cards} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const addQuote = db.prepare(`INSERT INTO ${quotes} VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const cardById = db.prepare(`SELECT payload FROM ${cards} WHERE revision = ? AND id = ?`);
  const cardChoices = db.prepare(`
    WITH matching AS (
      SELECT category, position, payload,
        CASE WHEN :topic IS NOT NULL AND json_array_length(topics) = 1 THEN 0 ELSE 1 END AS priority
      FROM ${cards}
      WHERE revision = :revision
        AND ((:topic IS NULL AND json_array_length(topics) <> 1)
          OR EXISTS (SELECT 1 FROM json_each(topics) WHERE value = :topic))
        AND (:minutes IS NULL OR minutes <= :minutes)
        AND (:indoors = 0 OR location IN ('실내', '어디서나'))
        AND (:easy = 0 OR difficulty = 'easy')
        AND id NOT IN (SELECT value FROM json_each(:excluded))
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY category ORDER BY priority, position) AS category_rank
      FROM matching
    )
    SELECT payload FROM ranked WHERE category_rank = 1 ORDER BY priority, position LIMIT 3
  `);
  const quoteByTopic = db.prepare(`
    SELECT text, source_label AS sourceLabel, source_url AS sourceUrl
    FROM ${quotes}
    WHERE revision = :revision AND (json_array_length(topics) = 0
      OR EXISTS (SELECT 1 FROM json_each(topics) WHERE value = :topic))
    ORDER BY (json_array_length(topics) = 0), position
    LIMIT 1
  `);

  return {
    isIndexed: revision => Boolean(hasRevision.get(revision)),
    index(revision, catalog) {
      if (hasRevision.get(revision)) return;
      catalog.cards.forEach((card, position) => {
        if (!demo && !card.approved) return;
        addCard.run(revision, position, card.id, card.category, card.minutes, card.location,
          card.difficulty ?? '', JSON.stringify(card.topicIds), JSON.stringify(card));
      });
      catalog.quotes.forEach((quote, position) => {
        if (quote?.approved !== true || typeof quote.usageTerms !== 'string' || !quote.usageTerms.trim() ||
            URL.parse(quote.sourceUrl ?? '')?.protocol !== 'https:' || !quote.text || !quote.sourceLabel) return;
        addQuote.run(revision, position, JSON.stringify(quote.topicIds ?? []),
          quote.text, quote.sourceLabel, quote.sourceUrl, quote.usageTerms);
      });
      mark.run(revision);
    },
    findCards(revision, { topicId, maxMinutes, indoorsOnly, easyOnly }, excluded) {
      const rows = cardChoices.all({
        revision, topic: topicId, minutes: maxMinutes, indoors: Number(indoorsOnly),
        easy: Number(easyOnly), excluded: JSON.stringify(excluded),
      });
      return rows.length === 3 ? rows.map(row => JSON.parse(row.payload)) : [];
    },
    findCard(revision, id) {
      const row = cardById.get(revision, id);
      return row ? JSON.parse(row.payload) : null;
    },
    findQuote(revision, topicId) {
      return quoteByTopic.get({ revision, topic: topicId }) ?? null;
    },
  };
}
