import { EmpathySafetyError } from './safety.js';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const MINUTE_MS = 60_000;
const TRANSIENT_BACKOFF_MS = 350;
const TRANSIENT_STATUS = new Set([408, 500, 502, 503, 504]);

export function createGeminiQueue({ generate, concurrency, requestsPerMinute, queueSize, inlineMs, deadlineMs }) {
  const jobs = new Map();
  const pending = [];
  const calls = [];
  let active = 0;
  let cooldownUntil = 0;
  let wake;
  let closed = false;

  function finish(job, state, result) {
    job.state = state;
    job.result = result;
    job.finishedAt = Date.now();
    job.expiresAt = job.finishedAt + MINUTE_MS * 5;
    job.input = undefined;
    job.onSuccess = undefined;
    job.onWithheld = undefined;
    job.resolve();
  }

  function finishWithSafeResponse(job) {
    try {
      finish(job, 'ready', job.onWithheld());
    } catch {
      finish(job, 'failed');
    }
  }

  function prune() {
    const now = Date.now();
    for (const [id, job] of jobs) {
      if (job.expiresAt && job.expiresAt <= now) jobs.delete(id);
    }
  }

  function drain() {
    clearTimeout(wake);
    if (closed || !pending.length) return;
    const now = Date.now();
    while (calls.length && calls[0] <= now - MINUTE_MS) calls.shift();
    const budgetOpensAt = calls.length >= requestsPerMinute ? calls[0] + MINUTE_MS : now;
    const allowedAt = Math.max(budgetOpensAt, cooldownUntil);
    for (let index = pending.length - 1; index >= 0; index--) {
      const waiting = pending[index];
      if (waiting.deadline > now && (!waiting.fallbackOnFailure || waiting.deadline > allowedAt)) continue;
      const job = pending.splice(index, 1)[0];
      if (job.fallbackOnFailure || job.safetyRetried || job.transientRetried) finishWithSafeResponse(job);
      else finish(job, 'failed');
    }
    while (pending.length && active < concurrency && allowedAt <= now && calls.length < requestsPerMinute) {
      const index = pending.findIndex(job => job.notBefore <= now);
      if (index === -1) break;
      void run(pending.splice(index, 1)[0]);
    }
    if (!pending.length) return;
    const nextDeadline = Math.min(...pending.map(job => job.deadline));
    const nextBudget = calls.length >= requestsPerMinute ? calls[0] + MINUTE_MS : allowedAt;
    const firstEligible = Math.min(...pending.map(job => job.notBefore));
    const nextAttempt = Math.max(nextBudget, cooldownUntil, firstEligible);
    const next = nextAttempt > now ? Math.min(nextDeadline, nextAttempt) : nextDeadline;
    wake = setTimeout(drain, Math.max(1, next - Date.now()));
    wake.unref();
  }

  async function run(job) {
    active++;
    calls.push(Date.now());
    const signal = AbortSignal.any([
      job.controller.signal, AbortSignal.timeout(Math.max(1, job.deadline - Date.now())),
    ]);
    try {
      const generated = await generate(job.input, signal, { safetyRetry: job.safetyRetried });
      if (job.state === 'pending') finish(job, 'ready', job.onSuccess(generated));
    } catch (error) {
      const rateLimited = error?.status === 429;
      const transient = TRANSIENT_STATUS.has(error?.status) || error?.name === 'TimeoutError' || error?.code === 'GEMINI_NETWORK';
      if (rateLimited) cooldownUntil = Math.max(cooldownUntil, Date.now() + (error.retryMs ?? MINUTE_MS));
      if (job.state === 'pending') {
        if (rateLimited && cooldownUntil < job.deadline) {
          pending.push(job);
        } else if (error instanceof EmpathySafetyError && error.retry && !job.safetyRetried && Date.now() < job.deadline) {
          job.safetyRetried = true;
          pending.push(job);
        } else if (transient && !job.transientRetried && Date.now() + TRANSIENT_BACKOFF_MS < job.deadline) {
          job.transientRetried = true;
          job.notBefore = Date.now() + TRANSIENT_BACKOFF_MS;
          pending.push(job);
        } else if (error instanceof EmpathySafetyError || job.safetyRetried || transient || job.fallbackOnFailure) {
          finishWithSafeResponse(job);
        } else {
          finish(job, 'failed');
        }
      }
    } finally {
      active--;
      drain();
    }
  }

  function get(id, owner) {
    prune();
    const job = jobs.get(id);
    if (!job || job.owner !== owner) return undefined;
    if (job.state === 'pending' && job.fallbackOnFailure && job.deadline <= Date.now()) {
      const index = pending.indexOf(job);
      if (index !== -1) pending.splice(index, 1);
      finishWithSafeResponse(job);
      job.controller.abort();
    }
    return job;
  }

  return {
    submit(owner, input, onSuccess, onWithheld, fallbackOnFailure = false) {
      prune();
      if (closed || active + pending.length >= queueSize) return null;
      const job = {
        id: randomUUID(), owner, input, onSuccess, onWithheld, fallbackOnFailure,
        safetyRetried: false, transientRetried: false, notBefore: 0,
        state: 'pending', deadline: Date.now() + (fallbackOnFailure ? Math.min(12000, deadlineMs) : deadlineMs), controller: new AbortController(),
      };
      job.done = new Promise(resolve => { job.resolve = resolve; });
      jobs.set(job.id, job);
      pending.push(job);
      drain();
      return job;
    },
    get,
    async waitInline(job, res) {
      const controller = new AbortController();
      const abort = () => controller.abort();
      res.once('close', abort);
      try {
        const timeout = delay(inlineMs, undefined, { signal: controller.signal, ref: false })
          .catch(error => { if (error.name !== 'AbortError') throw error; });
        await Promise.race([job.done, timeout]);
      } finally {
        res.off('close', abort);
        abort();
      }
    },
    cancel(id, owner) {
      const job = get(id, owner);
      if (!job) return;
      const index = pending.indexOf(job);
      if (index >= 0) pending.splice(index, 1);
      if (job.state === 'pending') {
        finish(job, 'cancelled');
        job.controller.abort();
      }
      jobs.delete(id);
      drain();
    },
    close() {
      closed = true;
      clearTimeout(wake);
      for (const job of jobs.values()) {
        if (job.state === 'pending') finish(job, 'cancelled');
        job.controller.abort();
      }
      pending.length = 0;
      jobs.clear();
    },
  };
}
