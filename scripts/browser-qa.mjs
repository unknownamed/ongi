import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createOngiServer } from '../server/app.js';
import { demoCatalog } from '../server/catalog.js';
import { createGeminiDemo } from '../server/empathy.js';
import { createStaticHandler } from '../server/static.js';

const secret = 'browser-integration-only-secret-32-bytes';
const qaGoogleId = 'integration-only.apps.googleusercontent.com';

async function start(t, { generate, identity } = {}) {
  const server = createOngiServer({
    secret, database: ':memory:', demo: true, catalog: demoCatalog, staticHandler: createStaticHandler(),
    geminiInlineMs: 10, geminiDemo: generate, identity,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel: process.env.ONGI_BROWSER_CHANNEL ?? 'chrome' });
  t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType:'text/javascript',
    body: `window.google={accounts:{id:{
      initialize(options){window.qaCredential=options.callback;},
      renderButton(element){const button=document.createElement('button');button.textContent='Google 인증 테스트';button.onclick=()=>window.qaCredential({credential:'fake-valid-google-token'});element.append(button);},
      disableAutoSelect(){}
    }}};`,
  }));
  return { page, base, errors, browser };
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
async function preview(page, base) {
  await page.goto(base);
  await button(page, '개발자 시연 시작').click();
}
async function write(page, text, { synthetic = false } = {}) {
  await button(page, '고민 적기').click();
  if (synthetic) await page.locator('#synthetic').check();
  await page.locator('#tx').fill(text);
  await button(page, '고민 보내기').click();
}
async function suggest(page) {
  await button(page, '지금 해볼 행동 보기').click();
  const link = page.locator('blockquote a');
  await page.waitForFunction(() => location.hash === '#cards' || Boolean(document.querySelector('blockquote a')));
  if (await link.count()) {
    assert.match(await link.getAttribute('href'), /^https:\/\//);
    await button(page, '지금 해볼 행동 보기').click();
  }
  await page.locator('[data-card]').first().waitFor();
}
async function selectAndSave(page) {
  await page.locator('[data-card]').first().click();
  await button(page, '이 행동 해보기').click();
  await button(page, '행동 마치기').click();
  await button(page, '조금만 해봤어요').click();
  await page.locator('#reflection').fill('가상 시연 메모');
  await button(page, '결과와 메모 저장하기').click();
  await page.getByText('오늘의 시도를 남겼어요.').waitFor();
}

test('browser integrates chat, citations, cards, records, topic, browse and help', async t => {
  const { page, base, errors } = await start(t);
  await preview(page,base);
  await write(page,'학교에서 발표가 떨려요.');
  await page.locator('.thread').getByText('발표를 생각할 때 어느 순간이 제일 마음에 걸려요?').waitFor();
  await page.locator('#tx').fill('1분만 쓸 수 있어요.');
  await button(page,'이어서 보내기').click();
  await page.getByText('쓸 수 있는 시간에 맞춰 볼게요.').waitFor();
  await button(page,'마음 정리').click();
  await page.locator('#draft').waitFor();
  assert.match(await page.locator('#draft').inputValue(), /발표/);
  await suggest(page);
  const initial=await page.locator('[data-card]').evaluateAll(elements=>elements.map(element=>element.dataset.card));
  assert.equal(initial.length,3);
  assert.equal(await page.locator('[data-card]').filter({hasText:'약 1분'}).count(),3);
  await button(page,'다른 카드 보기').click();
  await button(page,'이전 카드 보기').waitFor();
  const alternate=await page.locator('[data-card]').evaluateAll(elements=>elements.map(element=>element.dataset.card));
  assert.ok(alternate.every(id=>!initial.includes(id)));
  await button(page,'이전 카드 보기').click();
  await selectAndSave(page);
  await button(page,'내 기록 보기').click();
  await page.locator('[data-rec]').first().click();
  await page.getByText('가상 시연 메모',{exact:true}).waitFor();
  await button(page,'기록 삭제하기').click();
  await button(page,'삭제하기').click();
  await page.getByText('아직 남긴 기록이 없어요.').waitFor();
  await button(page,'홈',{exact:true}).click();
  await button(page,'주제 골라보기').click();
  await button(page,'가족과의 일').click();
  await page.getByText('가족과 관련된 일이 마음에 걸리는군요.',{exact:false}).waitFor();
  await button(page,'홈').click();
  await button(page,'고민 없이 행동카드 보기  ›').click();
  await page.locator('[data-card]').first().waitFor();
  assert.equal(await page.locator('blockquote').count(),0);
  await button(page,'홈').click();
  await write(page,'그냥 살고 싶지 않아요.');
  await page.getByText('지금 도움이 필요한가요?').waitFor();
  await page.getByText('말을 어떻게 꺼낼지 몰라도 괜찮아요.').waitFor();
  assert.equal(await page.locator('[data-card]').count(),0);
  assert.deepEqual(errors,[]);
});

test('browser cancels a waiting generation, retries a failed request, and keeps the newer screen', async t => {
  const { page,base,errors }=await start(t,{generate:async (_input,signal)=>{
    await delay(2800,undefined,{signal});
    return '발표가 마음에 걸리는군요.';
  }});
  await preview(page,base);
  const pending=page.waitForResponse(response=>response.url().endsWith('/conversation')&&response.status()===202);
  await write(page,'학교 발표 생각만 하면 떨려요.',{synthetic:true});
  const job=await (await pending).json();
  const deleted=page.waitForResponse(response=>response.request().method()==='DELETE'&&response.url().endsWith(job.statusPath));
  await button(page,'추천 기다리기 그만두기').click();
  assert.equal((await deleted).status(),204);
  assert.equal((await page.request.get(base+job.statusPath)).status(),404);
  let simulateFailure=true;
  await page.route('**/api/v1/recommendations',route=>{
    if(!simulateFailure)return route.continue();
    simulateFailure=false;
    return route.fulfill({status:503,json:{error:{message:'가상 일시 장애예요.'}}});
  });
  await button(page,'고민 없이 행동카드 보기  ›').click();
  await page.getByRole('alert').getByText('가상 일시 장애예요.').waitFor();
  await button(page,'다시 시도').click();
  await page.locator('[data-card]').first().waitFor();
  assert.deepEqual(errors,[]);
});

test('browser consumes a verified sign-in session, keeps records after reload, and clears identity at logout', async t => {
  let verified=0;
  const { page,base,errors,browser }=await start(t,{identity:{
    clientId:qaGoogleId,
    async verify(token){
      if(token!=='fake-valid-google-token')throw Error('credential not accepted');
      verified++;
      return 'same-qa-google-subject';
    },
  }});
  await page.goto(base);
  await button(page,'Google 인증 테스트').click();
  await button(page,'고민 적기').waitFor();
  assert.equal(verified,1);
  await button(page,'고민 없이 행동카드 보기  ›').click();
  await page.locator('[data-card]').first().waitFor();
  await selectAndSave(page);
  await page.reload();
  await button(page,'내 기록 보기  ›').click();
  await page.locator('[data-rec]').first().waitFor();
  const outsider=await browser.newPage();
  await outsider.goto(base);
  const res=await outsider.request.get(base+'/api/v1/records');
  assert.deepEqual((await res.json()).items,[]);
  await button(page,'로그아웃').click();
  await button(page,'Google 인증 테스트').waitFor();
  assert.equal((await (await page.request.get(base+'/api/v1/bootstrap')).json()).auth.signedIn,false);
  assert.deepEqual(errors,[]);
});

test('browser can display a substantive answer through actual Gemini', {
  skip: process.env.ONGI_BROWSER_GEMINI !== '1' || !process.env.GEMINI_API_KEY,
}, async t => {
  const generate=createGeminiDemo({key:process.env.GEMINI_API_KEY,model:process.env.GEMINI_MODEL});
  const {page,base}=await start(t,{generate});
  await preview(page,base);
  const response=page.waitForResponse(async result=>{
    if(!/\/(conversation|recommendation-jobs\/[^/]+)$/.test(result.url())||result.status()!==200)return false;
    return (await result.json()).state==='message';
  });
  await write(page,'가상 시연에서 내일 학교 발표가 떨려요.',{synthetic:true});
  const message=await (await response).json();
  assert.equal(message.reply.kind,'generated');
  await page.locator('.thread').getByText(message.reply.text,{exact:false}).waitFor();
  await suggest(page);
  assert.equal(await page.locator('[data-card]').count(),3);
});
