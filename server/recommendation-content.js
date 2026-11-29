import { randomInt } from 'node:crypto';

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
    SELECT id, category, payload
    FROM ${cards}
    WHERE revision = :revision
      AND ((:topic IS NULL AND json_array_length(topics) <> 1)
        OR EXISTS (SELECT 1 FROM json_each(topics) WHERE value = :topic))
      AND (:minutes IS NULL OR minutes <= :minutes)
      AND (:indoors = 0 OR location IN ('실내', '어디서나'))
      AND (:easy = 0 OR difficulty = 'easy')
      AND (:rest = 0 OR category IN ('rest', 'sense', 'interest', 'notice'))
    ORDER BY CASE WHEN :topic IS NOT NULL AND json_array_length(topics) = 1 THEN 0 ELSE 1 END, position
  `);
  const quoteByTopic = db.prepare(`
    SELECT text, source_label AS sourceLabel, source_url AS sourceUrl, (json_array_length(topics) = 0) AS isGlobal
    FROM ${quotes}
    WHERE revision = :revision AND (json_array_length(topics) = 0
      OR EXISTS (SELECT 1 FROM json_each(topics) WHERE value = :topic))
    ORDER BY (json_array_length(topics) = 0), position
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
    findCards(revision, { topicId, maxMinutes, indoorsOnly, easyOnly, restOnly, contextTag }, initialExcluded, round) {
      const eligible = cardChoices.all({
        revision, topic: topicId, minutes: maxMinutes, indoors: Number(indoorsOnly),
        easy: Number(easyOnly), rest: Number(restOnly),
      });
      return selectCardRound(eligible, initialExcluded, round, row => JSON.parse(row.payload), contextTag);
    },
    findCard(revision, id) {
      const row = cardById.get(revision, id);
      return row ? JSON.parse(row.payload) : null;
    },
    findQuote(revision, topicId, vary, allowedQuotes) {
      return selectQuote(quoteByTopic.all({ revision, topic: topicId }), vary, allowedQuotes);
    },
  };
}

export const quoteKey = ({ text, sourceUrl }) => JSON.stringify([text, sourceUrl]);

export function selectQuote(rows, vary = false, allowedQuotes) {
  if (allowedQuotes) rows = rows.filter(row => allowedQuotes.has(quoteKey(row)));
  if (rows.length === 0) return null;
  const matches = rows.filter(row => row.isGlobal === rows[0].isGlobal);
  const { text, sourceLabel, sourceUrl } = matches[vary ? randomInt(matches.length) : 0];
  return { text, sourceLabel, sourceUrl };
}

export function selectCardRound(eligible, initialExcluded, round, decode, contextTag) {
  const targeted = [];
  const general = [];
  for (const row of eligible) {
    const card = decode(row);
    if (!card.contextTags?.length) general.push(card);
    else if (card.contextTags.includes(contextTag)) targeted.push(card);
  }
  const candidates = [...targeted, ...general];
  const shown = new Set(initialExcluded);
  for (let page = 0; page <= round; page++) {
    const group = [];
    const categories = new Set();
    for (const row of candidates) {
      if (shown.has(row.id) || categories.has(row.category)) continue;
      group.push(row);
      categories.add(row.category);
      shown.add(row.id);
      if (group.length === 3) break;
    }
    if (group.length < 3) return [];
    if (page === round) return group;
  }
}
