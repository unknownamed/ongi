export const template = '그 일이 계속 마음에 남아 있을 수 있어요. 지금 해볼 만한 작은 행동을 골라볼 수 있어요.';

// Prototype routing for explicit language. It does not classify or diagnose a person.
export function shouldShowSupport(text) {
  const normalized = text.normalize('NFKC').replace(/[\s\p{P}\p{Cf}]/gu, '');
  return /죽고싶|죽을거|죽어버리|살기싫|살고싶지않|삶을끝내|목숨을끊|스스로목숨|자살|자해|내몸을해치/.test(normalized);
}

export function createGeminiDemo({ key, model = 'gemini-3.5-flash-lite', fetchImpl = fetch }) {
  if (!key || !/^gemini-[a-z0-9.-]+$/.test(model)) throw new Error('Gemini demo needs a valid API key and model name');
  return async (syntheticText, signal) => {
    const deadline = AbortSignal.timeout(4000);
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text:
          '성인 개발자가 입력한 가상의 서비스 시연 사례다. 사례에 직접 적힌 상황과 감정만 짧게 되짚는 한국어 공감 한 문장을 출력한다. 격식 없는 해요체를 쓴다. 예: “시험 결과가 걱정돼요.” → “시험 결과가 마음에 걸리는군요.” 말하지 않은 신체 반응이나 이유를 덧붙이지 않고 “누구나 그래요”처럼 일반화하지 않는다. 개인정보, 진단, 치료, 행동 추천, 확언, 명언, URL, 질문은 포함하지 않는다.'
        }] },
        contents: [{ role: 'user', parts: [{ text: syntheticText }] }],
        generationConfig: {
          maxOutputTokens: 1024,
          ...(model.startsWith('gemini-3.') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
        },
      }),
    });
    if (!response.ok) {
      const retryAfter = response.headers.get('retry-after');
      const seconds = Number(retryAfter);
      const retryMs = retryAfter === null ? 60_000 : Number.isFinite(seconds)
        ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
      throw Object.assign(new Error('Gemini request failed'), {
        status: response.status,
        retryMs: retryMs > 0 ? retryMs : 60_000,
      });
    }
    const data = await response.json();
    const candidate = data.candidates?.[0];
    const line = candidate?.content?.parts?.filter(part => !part.thought)
      .map(part => part.text ?? '').join('').trim();
    if (candidate?.finishReason !== 'STOP' || !line || [...line].length > 150 ||
        /[\r\n<>?？]|https?:|[\w.+-]+@[\w.-]+|(?:\d[ -]?){7}|진단|약을\s*복용/i.test(line) || shouldShowSupport(line)) {
      throw new Error('Gemini did not return a usable sentence');
    }
    return line;
  };
}
