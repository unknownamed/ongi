import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createPayloadCodec } from '../security.js';
import { EmpathySafetyError, safetyEmpathy } from '../safety.js';
import { inTransaction, lockScope } from './db.js';

const MINUTE = 60_000;
const RESULT_TTL = 5 * MINUTE;
const LEASE = 10_000;
const TRANSIENT_STATUS = new Set([408, 500, 502, 503, 504]);
const BACKOFF = 350;
const dbTime = async client => (await client.query('SELECT floor(1000 * extract(epoch FROM clock_timestamp()))::float8 AS ms')).rows[0].ms;

export function createPostgresQueue(pool, scope, security, options, defer) {
  const { generate, concurrency, requestsPerMinute, queueSize, inlineMs, deadlineMs } = options;
  const codec = createPayloadCodec(security, 'gemini-job-encryption');
  const aad = job => `${scope}:${job.id}:${job.owner}`;
  const guarded = task => inTransaction(pool, async db => {
    await lockScope(db, 'ongi-gemini', scope);
    return task(db, await dbTime(db));
  });

  async function expire(db, now) {
    await db.query(`UPDATE ongi_jobs
      SET state=CASE WHEN fallback_on_failure OR safety_retried OR transient_retried THEN 'ready' ELSE 'failed' END,
          payload=NULL, expires_at=$2::bigint+${RESULT_TTL}, lease_id=NULL, lease_until=NULL
      WHERE scope=$1 AND state='pending' AND deadline <= $2 AND (fallback_on_failure OR COALESCE(lease_until,0) <= $2)`, [scope, now]);
    await db.query('DELETE FROM ongi_jobs WHERE scope=$1 AND expires_at <= $2 AND COALESCE(lease_until,0) <= $2', [scope, now]);
  }

  async function read(id, owner) {
    const { rows } = await pool.query(`SELECT * FROM ongi_jobs WHERE scope=$1 AND id=$2 AND owner=$3 AND state <> 'cancelled'
      AND expires_at > floor(1000 * extract(epoch FROM clock_timestamp()))::bigint`, [scope, id, owner]);
    const job = rows[0];
    if (!job) return null;
    if (job.state === 'ready') {
      const empathy = job.result ? codec.open(aad(job), job.result) : { kind: 'template', text: safetyEmpathy };
      return { id, state: job.state, finishedAt: Number(job.expires_at) - RESULT_TTL, result: { empathy, context: codec.open(aad(job), job.context) } };
    }
    return { id, state: job.state };
  }

  async function claim() {
    return guarded(async (db, now) => {
      await expire(db, now);
      await db.query('DELETE FROM ongi_gemini_attempts WHERE scope=$1 AND started_at <= $2', [scope, now - MINUTE]);
      const { rows: [budget] } = await db.query(`
        SELECT (SELECT count(*)::int FROM ongi_gemini_attempts WHERE scope=$1) AS attempts,
          (SELECT count(*)::int FROM ongi_jobs WHERE scope=$1 AND lease_until > $2) AS active,
          (SELECT min(started_at) FROM ongi_gemini_attempts WHERE scope=$1) AS oldest_attempt,
          COALESCE((SELECT until_at FROM ongi_gemini_cooldowns WHERE scope=$1),0) AS cooldown
      `, [scope, now]);
      const budgetAt = budget.attempts >= requestsPerMinute ? Number(budget.oldest_attempt) + MINUTE : now;
      const allowedAt = Math.max(budgetAt, Number(budget.cooldown));
      if (allowedAt > now) {
        await db.query(`UPDATE ongi_jobs SET state='ready', payload=NULL, expires_at=$2::bigint+$3
          WHERE scope=$1 AND state='pending' AND fallback_on_failure AND lease_id IS NULL AND deadline <= $4`,
        [scope, now, RESULT_TTL, allowedAt]);
        return null;
      }
      if (budget.active >= concurrency) return null;

      const { rows: [job] } = await db.query(`
        UPDATE ongi_jobs SET lease_id=$3, lease_until=$2::bigint+${LEASE}
        WHERE (scope,id) = (
          SELECT scope,id FROM ongi_jobs
          WHERE scope=$1 AND state='pending' AND deadline > $2 AND not_before <= $2 AND COALESCE(lease_until,0) <= $2
          ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
        ) RETURNING *
      `, [scope, now, randomUUID()]);
      if (!job) return null;
      await db.query('INSERT INTO ongi_gemini_attempts VALUES ($1,$2)', [scope, now]);
      return { ...job, claimedAt: now };
    });
  }

  async function settle(job, text, error) {
    return guarded(async (db, now) => {
      const rateLimited = error?.status === 429;
      const cooldown = rateLimited ? now + (error.retryMs ?? MINUTE) : null;
      if (cooldown) {
        await db.query(`INSERT INTO ongi_gemini_cooldowns VALUES ($1,$2)
          ON CONFLICT(scope) DO UPDATE SET until_at=greatest(ongi_gemini_cooldowns.until_at, excluded.until_at)`, [scope, cooldown]);
      }
      const safety = error instanceof EmpathySafetyError;
      const transient = TRANSIENT_STATUS.has(error?.status) || error?.name === 'TimeoutError' || error?.code === 'GEMINI_NETWORK';
      const deadline = Number(job.deadline);
      const retrySafety = safety && error.retry && !job.safety_retried && now < deadline;
      const retryTemporary = transient && !job.transient_retried && now + BACKOFF < deadline;
      const retry = (rateLimited && cooldown < deadline) || retrySafety || retryTemporary;
      if (retry) {
        await db.query(`UPDATE ongi_jobs SET lease_id=NULL, lease_until=NULL, not_before=$4,
          safety_retried=safety_retried OR $5, transient_retried=transient_retried OR $6
          WHERE scope=$1 AND id=$2 AND lease_id=$3 AND state='pending'`,
        [scope, job.id, job.lease_id, retryTemporary ? now + BACKOFF : now, retrySafety, retryTemporary]);
      } else {
        const fallback = safety || transient || job.safety_retried || job.fallback_on_failure;
        const state = !error || fallback ? 'ready' : 'failed';
        const result = !error ? codec.seal(aad(job), { kind: 'generated', text }) : null;
        await db.query(`UPDATE ongi_jobs SET state=$4, result=$5, payload=NULL, expires_at=$6, lease_id=NULL, lease_until=NULL,
          context=CASE WHEN $4='ready' THEN context ELSE NULL END
          WHERE scope=$1 AND id=$2 AND lease_id=$3 AND state='pending'`,
        [scope, job.id, job.lease_id, state, result, now + RESULT_TTL]);
      }
      await db.query(`UPDATE ongi_jobs SET lease_id=NULL, lease_until=NULL
        WHERE scope=$1 AND id=$2 AND lease_id=$3 AND state='cancelled'`, [scope, job.id, job.lease_id]);
    });
  }

  async function advance() {
    const job = await claim();
    if (!job) return;
    let text, failure;
    try {
      const { input } = codec.open(aad(job), job.payload);
      text = await generate(input, AbortSignal.timeout(Math.max(1, Math.min(LEASE - 1000, Number(job.deadline) - job.claimedAt))),
        { safetyRetry: job.safety_retried });
    } catch (error) {
      failure = error;
    }
    await settle(job, text, failure);
  }

  return {
    async submit(owner, input, context) {
      return guarded(async (db, now) => {
        await expire(db, now);
        const { rows: [capacity] } = await db.query(`SELECT count(*)::int AS pending FROM ongi_jobs
          WHERE scope=$1 AND state='pending'`, [scope]);
        if (capacity.pending >= queueSize) return null;
        const job = { id: randomUUID(), owner, state: 'pending' };
        const fallbackOnFailure = Boolean(context.conversation);
        const deadline = now + (fallbackOnFailure ? Math.min(12000, deadlineMs) : deadlineMs);
        await db.query(`INSERT INTO ongi_jobs (scope,id,owner,payload,context,state,created_at,deadline,expires_at,fallback_on_failure)
          VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9)`, [scope, job.id, owner,
          codec.seal(aad(job), { input }), codec.seal(aad(job), context), now, deadline, deadline + RESULT_TTL, fallbackOnFailure]);
        return job;
      });
    },
    async waitInline(job) {
      const task = advance().catch(() => console.error('Unable to process Gemini queue'));
      defer?.(task);
      const timer = new AbortController();
      try {
        await Promise.race([task, delay(inlineMs, undefined, { signal: timer.signal }).catch(error => {
          if (error.name !== 'AbortError') throw error;
        })]);
      } finally {
        timer.abort();
      }
      return await read(job.id, job.owner) ?? { ...job, state: 'cancelled' };
    },
    async get(id, owner) {
      const job = await read(id, owner);
      if (job?.state !== 'pending') return job;
      return this.waitInline({ ...job, owner });
    },
    cancel: (id, owner) => pool.query(`UPDATE ongi_jobs SET state='cancelled', payload=NULL, context=NULL, result=NULL
      WHERE scope=$1 AND id=$2 AND owner=$3`, [scope, id, owner]),
    close() {},
  };
}
