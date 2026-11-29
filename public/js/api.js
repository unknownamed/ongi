export async function api(path, { method = 'GET', body, signal } = {}) {
  const deadline = AbortSignal.timeout(15_000);
  const response = await fetch('/api/v1' + path, {
    method, signal: signal ? AbortSignal.any([signal, deadline]) : deadline, credentials: 'same-origin',
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  }).catch(error => {
    if (signal?.aborted) throw error;
    throw new Error('서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  });
  if (response.status === 204) return undefined;
  const result = await response.json().catch(() => { throw Error('서버 응답을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요.'); });
  if (!response.ok) throw new Error(result.error?.message ?? '잠시 뒤 다시 시도해 주세요.');
  return result;
}

export function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const cancelled = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancelled);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancelled, { once: true });
  });
}
