const DAY_MS = 86_400_000;
const KOREA_OFFSET_MS = 9 * 60 * 60 * 1000;
const date = value => new Date(value).toISOString().slice(0, 10);
const empty = () => ({ completed: 0, partial: 0, deferred: 0 });

export async function summarizeRecords(period, day, loadRecords) {
  const point = new Date(day);
  const year = point.getUTCFullYear();
  const month = point.getUTCMonth();
  const weekStart = point.getTime() - ((point.getUTCDay() + 6) % 7) * DAY_MS;
  const quarter = month - month % 3;
  const ranges = {
    day: [point.getTime(), point.getTime() + DAY_MS],
    week: [weekStart, weekStart + 7 * DAY_MS],
    month: [Date.UTC(year, month, 1), Date.UTC(year, month + 1, 1)],
    quarter: [Date.UTC(year, quarter, 1), Date.UTC(year, quarter + 3, 1)],
    year: [Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1)],
  };
  const [start, end] = ranges[period];
  const startDate = date(start);
  const endDate = date(end);
  const records = await loadRecords(new Date(start - KOREA_OFFSET_MS).toISOString(),
    new Date(end - KOREA_OFFSET_MS).toISOString());
  const totals = empty();
  const groups = new Map();
  for (const record of records) {
    const key = date(Date.parse(record.createdAt) + KOREA_OFFSET_MS);
    const bucket = ['quarter', 'year'].includes(period) ? key.slice(0, 7) : key;
    if (!groups.has(bucket)) groups.set(bucket, empty());
    groups.get(bucket)[record.outcome]++;
    totals[record.outcome]++;
  }
  return {
    period, timeZone: 'Asia/Seoul', startDate, endDateExclusive: endDate, totals,
    buckets: [...groups.keys()].sort().map(bucket => ({ bucket, ...groups.get(bucket) })),
  };
}

export function koreanDate(now = Date.now()) {
  return date(now + KOREA_OFFSET_MS);
}
