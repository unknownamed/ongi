/* 온기 · Figma(hvuwIkO3oqz27VWegT0jSp) 기반 인터랙티브 프론트엔드 · 바닐라 JS */
import { api, wait } from './api.js';

const $=selector=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const outcomes={completed:'해봤어요',partial:'조금만 해봤어요',deferred:'다음으로 미룰래요'};

async function onCred({credential}) {
  try {
    await api('/auth/google',{method:'POST',body:{credential}});
    S.bootstrap=await api('/bootstrap');
    if (!S.bootstrap.auth.signedIn) throw Error('로그인 세션을 확인하지 못했어요.');
    S.user=true;
    go('home');
  } catch(error) { showError(error); }
}

async function logout() {
  try {
    await api('/auth/logout',{method:'POST'});
    window.google?.accounts?.id?.disableAutoSelect();
    S.user=false;
    S.bootstrap.auth.signedIn=false;
    S.rec=[];
    S.sel=null;
    resetConversation();
    go('login');
    S.bootstrap=await api('/bootstrap');
  } catch(error) { showError(error); }
}
function mountGoogle(){
 const box=$('#gbtn');if(!box)return;
 const GOOGLE_CLIENT_ID=S.bootstrap?.auth?.googleClientId;
 if(!GOOGLE_CLIENT_ID){box.innerHTML='<button class="b p google-login" type="button" disabled aria-disabled="true"><span class="google-mark">G</span>Google로 로그인하기</button>';return}
 let n=0;const t=setInterval(()=>{
  if(!document.body.contains(box)){clearInterval(t);return}
  if(window.google&&google.accounts&&google.accounts.id){clearInterval(t);
   google.accounts.id.initialize({client_id:GOOGLE_CLIENT_ID,callback:onCred});
   google.accounts.id.renderButton(box,{theme:'outline',size:'large',shape:'pill',text:'continue_with',locale:'ko',width:320});
  }else if(++n>50){clearInterval(t);box.innerHTML='<p class="lerr">Google 로그인을 불러오지 못했어요.<br>네트워크를 확인하고 새로고침해 주세요.</p>'}
 },100)}
const ic=(d,c='#8b4142',s=22)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I={go:ic('<path d="M9 5l7 7-7 7"/>')};
const lamp=(s=34)=>`<svg width="${s}" height="${s}" viewBox="0 0 34 34"><path d="M8 24c0-8 3-15 9-15s9 7 9 15z" fill="#e8a58f"/><rect x="15" y="24" width="4" height="5" fill="#8b4142"/><rect x="10" y="29" width="14" height="3" rx="1.5" fill="#8b4142"/></svg>`;
const star=(s=40,c='#8b4142')=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24"><path d="M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z" fill="${c}"/></svg>`;
const nl=t=>t.replace(/\n/g,'<br>');
const S={
 user:false,sc:'boot',bootstrap:null,text:'',thread:[],conversationToken:null,
 recommendation:null,previousRecommendation:null,card:null,res:null,note:'',
 rec:[],sel:null,requestId:null,help:null,helpNotice:'',failure:null,retry:null,
 inflight:null,synthetic:false,submitting:false,
};
const cardText=c=>({
 t:esc(c.title),k:esc(c.categoryLabel),m:'약 '+c.minutes+'분',pl:esc(c.location),
 pd:esc(c.description),ph:esc(c.description),pe:esc(c.easierAlternative), stop:esc(c.stopInstruction),
});
const VALID=['d','login','home','write','topics','load','emp','cards','doing','res','refl','fin','recs','rd','del','help','boot'];

function cancelCurrent() {
 const active=S.inflight;
 if(!active)return;
 S.inflight=null;
 active.cancelled=true;
 active.controller.abort();
 if(active.path) void api(active.path,{method:'DELETE'}).catch(()=>{});
}
function resetConversation() {
 cancelCurrent();
 Object.assign(S,{text:'',thread:[],conversationToken:null,recommendation:null,previousRecommendation:null,card:null,res:null,note:'',requestId:null});
}
function go(id,{pop=false,replace=false}={}) {
 if(!VALID.includes(id)) id='home';
 if(!S.user&&!['login','boot','help'].includes(id)) id='login';
 if(S.user&&id==='login')id='home';
 if(id==='load'&&!S.inflight) id='home';
 if(id==='emp'&&!S.thread.length&&!S.recommendation) id='home';
 if(id==='cards'&&!S.recommendation?.cards?.length) id='home';
 if(['d','doing','res','refl'].includes(id)&&(!S.card||!S.recommendation)) id='home';
 if(['rd','del'].includes(id)&&!S.sel) id='recs';
 if(id!=='load') cancelCurrent();
 S.sc=id;
 if(!pop)history[replace?'replaceState':'pushState']({sc:id},'','#'+id);
 render();
 window.scrollTo(0,0);
}
function showError(error,retry=null) {
 S.failure=error.message||'잠시 뒤 다시 시도해 주세요.';
 S.retry=retry;
 render();
}
async function execute(body,path,accept) {
 cancelCurrent();
 S.failure=null;S.retry=null;
 const from=S.sc;
 const active={cancelled:false,path:null,controller:new AbortController()};
 S.inflight=active;
 go('load');
 try {
  let result=await api(path,{method:'POST',body});
  while(result.state==='pending') {
   active.path=result.statusPath.replace(/^\/api\/v1/,'');
   if(active.cancelled) {
    await api(active.path,{method:'DELETE'}).catch(()=>{});
    return;
   }
   await wait(result.retryAfterSeconds*1000,active.controller.signal);
   result=await api(active.path,{signal:active.controller.signal});
  }
  if(active.cancelled)return;
  S.inflight=null;
  if(result.state==='support'){
   resetConversation();
   return openHelp(result.helpPath,result.message);
  }
  accept(result);
 }catch(error){
  if(active.cancelled)return;
  S.inflight=null;
  go(from==='load'?'home':from);
  showError(error,()=>execute(body,path,accept));
 }
}
function openHelp(path='/api/v1/help',notice='') {
 S.help=null;
 S.helpNotice=notice;
 S.failure=null;
 go('help');
 void api(path.replace(/^\/api\/v1/,'')).then(data=>{
  if(S.sc==='help'){S.help=data;render();}
 }).catch(error=>{if(S.sc==='help')showError(error,()=>openHelp(path,notice));});
}
function message(text) {
 const draft=text.trim();
 if(!draft)return;
 const body={action:'message',text:draft,
  ...(S.conversationToken?{conversationToken:S.conversationToken}:{}),
  ...(S.synthetic?{synthetic:true}:{})};
 void execute(body,'/conversation',data=>showMessage(data,draft));
}
function showMessage(data,input) {
 if(data.state!=='message')throw Error('대화 응답을 확인하지 못했어요.');
 if(input)S.thread.push({role:'나',text:input});
 S.thread.push({role:'온기',text:data.reply.text});
 if(data.question)S.thread.push({role:'온기',text:data.question});
 S.conversationToken=data.conversationToken;
 S.text='';
 go('emp');
}
function acceptCards(data,{browse=false,reroll=false}={}) {
 S.previousRecommendation=reroll?S.recommendation:null;
 if(data.state==='no_cards') {
  const prior=S.previousRecommendation;
  S.previousRecommendation=null;
  if(prior)S.recommendation=prior;
  else S.recommendation=null;
  go(prior?'cards':S.thread.length?'emp':'home');
  showError(Error(data.message));
  return;
 }
 if(data.state!=='ready')throw Error('행동카드 응답을 확인하지 못했어요.');
 S.recommendation=data;
 S.card=null;
 if(browse||reroll||!data.quote)go('cards');
 else go('emp');
}
function newBrowse(){
 resetConversation();
 void execute({mode:'browse'},'/recommendations',data=>acceptCards(data,{browse:true}));
}
function recommend(){
 void execute({action:'recommend',conversationToken:S.conversationToken},'/conversation',acceptCards);
}
async function loadRecords(){
 go('recs');
 S.rec=null;
 render();
 try {
  const data=await api('/records');
  if(S.sc==='recs'){S.rec=data.items;render();}
 }catch(error){if(S.sc==='recs')showError(error,loadRecords);}
}
async function perform(operation,retry) {
 if(S.submitting)return;
 S.submitting=true;
 const from=S.sc;
 try { await operation(); }
 catch(error) { if(S.sc===from)showError(error,retry); }
 finally { S.submitting=false; }
}
const PH=(on)=>`<div class="hd"><div class="hin"><button class="logo" data-go="home">${lamp(41)}<span>온기</span></button><div class="menu"><button class="mi ${on==='h'?'on':''}" data-go="home">홈</button><button class="mi ${on==='c'?'on':''}" data-go="cards0">행동카드</button><button class="mi ${on==='r'?'on':''}" data-go="recs">내 기록</button></div><div class="hr"><button class="hl" data-go="help">도움 안내</button><button class="hl lo" data-logout>로그아웃</button></div></div><div class="line"></div></div>`;
const PHL=()=>`<div class="hd"><div class="hin"><span class="logo">${lamp(41)}<span>온기</span></span></div><div class="line"></div></div>`;
const STEP=i=>`<div class="steps">${['고민 선택','추천 확인','행동 선택','시도 기록'].map((s,j)=>`<div class="st ${j===i?'on':''}"><i>${j+1}</i>${s}</div>`).join('')}</div>`;
const BK=(l,g)=>`<div><button class="back" data-go="${g}">‹  ${l}</button></div>`;
const T=(a,b)=>`<div><h1>${a}</h1>${b?`<p class="ps">${b}</p>`:''}</div>`;
const B=(c,l,g,x='')=>`<button class="b ${c}" ${g?`data-go="${g}"`:''} ${x}>${l}</button>`;
const side=(a,b)=>`<div class="pn l"><h3>${a}</h3><p>${nl(b)}</p></div>`;
const cdPC=(card)=>{const c=cardText(card);return `<button class="cd" data-card="${esc(card.id)}"><div class="im">${star(44,'#8b4142')}<span style="font:700 18px var(--f-head);color:var(--burnt-rose)">${c.k}</span><span style="font-size:18px;color:var(--muted)">${c.m}</span></div><h4>${c.t}</h4><p>${c.pd}</p><span class="go">이 행동 보기  ›</span></button>`};
function pcBody(){
 const sc=S.sc,k=sc,c=S.card&&cardText(S.card);const P=(on,inner)=>`<div class="pc">${PH(on)}<div class="pg">${inner}</div></div>`;
 switch(k){
 case 'boot':return '<div class="center"><p>온기를 불러오고 있어요.</p></div>';
 case 'login':return `<div class="pc">${PHL()}<div class="pg"><div class="split" style="gap:54px;align-items:center"><div style="width:613px;flex:none"><h1 class="big" style="font-size:64px;line-height:82px">온기에 오신 걸<br>환영해요</h1><p class="ps" style="margin-top:12px">Google 계정으로 로그인해서 시작할 수 있어요.</p><div id="gbtn" style="margin-top:32px;min-height:44px"></div><p class="lnote">Google 로그인은 서버에서 확인해요.</p>${S.bootstrap?.demo?.developerLogin?B('v','개발자 시연 시작','','data-preview'):''}<p>${B('f','도움 안내','help')}</p></div><div class="ill" style="flex:1;height:440px">${lamp(180)}</div></div></div></div>`;
 case 'home':return P('h',`<div class="split" style="gap:54px;align-items:center;margin-top:0"><div style="width:613px;flex:none"><h1 class="big" style="font-size:64px;line-height:82px">오늘 할 수 있는<br>작은 일 하나</h1><p class="ps" style="margin-top:12px">고민을 적어도 좋고, 가볍게 해볼 행동부터 골라도 좋아요.</p><div class="row3" style="margin-top:26px">${B('p','고민 적기','write')}${B('v','주제 골라보기','topics')}</div><div style="margin-top:26px">${B('f','고민 없이 행동카드 보기  ›','cards0')}</div></div><div class="ill" style="flex:1;height:440px">${lamp(180)}</div></div><div class="grid3" style="grid-template-columns:1fr 1fr;gap:20px;margin-top:6px"><div class="pn" style="height:195px;gap:8px"><h3 style="font-size:27px;line-height:37px">오늘 바로 해보기</h3><p style="color:var(--muted)">마음에 드는 행동을 먼저 찾아볼 수 있어요.</p>${B('f','행동카드 둘러보기  ›','cards0')}</div><div class="pn" style="height:195px;gap:8px"><h3 style="font-size:27px;line-height:37px">내가 남긴 시도</h3><p style="color:var(--muted)">기록하고 싶었던 행동을 다시 확인해요.</p>${B('f','내 기록 보기  ›','recs')}</div></div>`);
 case 'write':return P('h',`${BK('홈으로','home')}${STEP(0)}${T('어떤 고민이 있나요?','한두 문장으로 충분해요.')}<div class="split"><div class="main"><div class="pn"><label for="tx">고민 적기</label><div class="ta"><textarea id="tx" maxlength="800" rows="4" placeholder="친구, 학교, 아무 말로 시작해도 좋아요.">${esc(S.text)}</textarea></div><div class="tool"><span>이름이나 연락처는 적지 않아도 돼요.</span>${B('f','지우기','','data-clear')}</div><div>${B('p','고민 보내기','','data-send')} ${S.bootstrap?.demo?B('v','예시 문장 넣기','','data-demo'):''}</div>${S.bootstrap?.demo?.geminiEnabled?`<label><input type="checkbox" id="synthetic" ${S.synthetic?'checked':''}> 가상 입력으로 Gemini 시연하기</label>`:''}</div></div><div class="aside">${side('고민 원문 저장 안 함','내 기록에는 추가되지 않아요.')}${B('o w','주제로 대신 고르기','topics')}${B('f w','고민 없이 행동카드 보기','cards0')}</div></div>`);
 case 'topics':return P('h',`${BK('홈으로','home')}${STEP(0)}${T('어떤 일이 마음에 있나요?','지금과 가장 가까운 주제를 골라보세요.')}<div class="split"><div class="main"><div class="pn" style="gap:10px;padding:27px">${S.bootstrap.topics.map(topic=>`<button class="sel" data-topic="${esc(topic.id)}"><span>${esc(topic.label)}</span>${I.go}</button>`).join('')}</div></div><div class="aside">${side('건너뛰어도 괜찮아요','지금은 고민을 고르지 않고 작은 행동부터 살펴볼 수 있어요.')}${B('o w','행동카드 바로 보기','cards0')}</div></div>`);
 case 'load':return P('h',`${STEP(0)}<div class="center" style="margin-top:-20px"><h1 style="font-size:46px;line-height:57px;color:var(--burnt-rose);font-family:var(--f-body);font-weight:400" class="pulse">지금 해볼 만한 행동을<br>찾고 있어요</h1><p class="ps">시간과 상황에 맞는 카드를 살펴볼게요.</p><div style="margin-top:28px">${B('f','추천 기다리기 그만두기','home')}</div></div>`);
 case 'emp':{const q=S.recommendation?.quote;return P('h',`${BK('홈으로','home')}${STEP(1)}${T('마음 이야기','온기와 한마디씩 주고받을 수 있어요.')}<div class="split"><div class="main"><div class="pn conversation-card"><div class="thread-head"><span class="thread-mark" aria-hidden="true">✦</span><div><strong>온기와 나누는 대화</strong><span>편한 만큼 천천히 이어가도 괜찮아요.</span></div></div><div class="thread" aria-live="polite" aria-label="온기와 나눈 대화">${S.thread.map(({role,text})=>`<div class="message ${role==='나'?'user':'ongi'}"><span class="speaker">${role==='나'?'나':'온기'}</span><p class="bubble">${esc(text)}</p></div>`).join('')}</div>${q?`<blockquote>${esc(q.text)}<cite><a href="${esc(q.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(q.sourceLabel)}</a></cite></blockquote>`:''}<div class="composer-head"><label for="tx">대화에 답장 남기기</label><span>보내면 온기가 이어서 답해요</span></div><div class="ta"><textarea id="tx" maxlength="800" rows="2" placeholder="마음에 남은 말을 적어보세요.">${esc(S.text)}</textarea></div><div>${B('p','이어서 보내기','','data-send')}</div><div id="draft-box"></div></div></div><div class="aside">${S.recommendation?B('p w','지금 해볼 행동 보기','cards'):B('p w','지금 해볼 행동 보기','','data-recommend')}${B('o w','마음 정리','','data-reflect')}${B('f w','여기서 마치기','home')}</div></div>`)}
 case 'cards':return P('c',`${BK('이전으로',S.thread.length?'emp':'home')}${STEP(2)}${T('지금 해볼 만한 일','상황에 맞는 행동을 하나 골라보세요.')}<div class="grid3">${S.recommendation.cards.map(cdPC).join('')}</div><div class="row3">${B('o','다른 카드 보기','','data-reroll')}${S.previousRecommendation?B('o','이전 카드 보기','','data-previous'):''}${B('f','건너뛰고 마치기','home')}</div>`);
 case 'd':return P('h',`${BK('카드 목록','cards')}${STEP(2)}${T(c.t,c.m+' · '+c.pl)}<div class="split"><div class="main" style="display:flex;flex-direction:column;gap:20px"><div class="pn" style="padding:30px;gap:14px;height:147px"><h3 style="font-size:27px;line-height:36px">이렇게 해봐요</h3><p style="font-size:24px;line-height:37px;margin-top:-6px">${c.ph}</p></div><div class="pn" style="padding:30px;gap:14px;height:142px"><h3 style="font-size:27px;line-height:36px">조금 더 쉽게</h3><p style="font-size:24px;line-height:32px;margin-top:-6px">${c.pe}</p></div></div><div class="aside"><div class="pn a" style="padding:27px;gap:14px"><div class="ill" style="width:74px;height:74px;border-radius:20px">${star(36,'#8b4142')}</div><h3 style="font-size:27px;line-height:37px">편한 만큼만 해요</h3><p style="color:var(--muted);font-size:20px;line-height:28px">${c.stop}</p>${B('p w','이 행동 해보기','','data-choose')}${B('f w','다른 카드 고르기','cards')}</div></div></div>`);
 case 'doing':return P('h',`${BK('이전으로','d')}${STEP(2)}<div class="split"><div class="main"><div>${T('편한 만큼만 해봐요.','정해진 시간이나 횟수를 꼭 채울 필요는 없어요.')}</div><div class="pn" style="margin-top:20px;padding:31px;gap:12px"><h3 style="font-size:30px;line-height:38px">하다가 힘들면 멈춰도 괜찮아요.</h3><p style="font-size:22px;line-height:28px;color:var(--muted)">원할 때만 지금 한 만큼을 기록할 수 있어요.</p></div></div><div class="aside"><div class="pn a" style="padding:27px;gap:11px">${B('p w','행동 마치기','res')}${B('v w','여기서 멈추기','res')}${B('f w','기록 없이 돌아가기','home')}</div></div></div>`);
 case 'res':return P('h',`${BK('이전으로','doing')}${STEP(3)}${T('어떻게 해봤나요?','원할 때만 오늘의 시도를 남길 수 있어요.')}<div class="split"><div class="main"><div class="pn" style="gap:10px;padding:27px">${Object.entries(outcomes).map(([id,r])=>`<button class="sel" data-res="${id}"><span>${r}</span>${I.go}</button>`).join('')}</div></div><div class="aside">${B('f w','기록 없이 마치기','home')}</div></div>`);
 case 'refl':return P('h',`${BK('이전으로','res')}${STEP(3)}${T('기억해두고 싶은 게 있나요?','한 줄 메모는 선택이에요.')}<div class="split"><div class="main"><div class="pn" style="padding:27px"><label for="reflection" class="memo-label">오늘의 한 줄 메모</label><div class="ta" style="height:160px;background:var(--porcelain)"><textarea id="reflection" rows="3" maxlength="160" placeholder="오늘의 행동에서 남은 게 있다면 적어보세요.">${esc(S.note)}</textarea></div><div class="tool"><span>메모는 내 기록에서 다시 볼 수 있어요.</span><span>${[...S.note].length}/160</span></div></div></div><div class="aside">${side('저장되는 내용','고른 행동, 시도 결과, 한 줄 메모가 내 기록에 저장돼요.')}${B('p w','결과와 메모 저장하기','','data-save')}${B('f w','기록 없이 마치기','home')}</div></div>`);
 case 'fin':return P('h',`${STEP(3)}<div class="center"><h1 style="font-size:46px">오늘의 시도를 남겼어요.</h1><p class="ps">원할 때 내 기록에서 다시 볼 수 있어요.</p><div class="row3" style="margin-top:28px">${B('p','내 기록 보기','recs')}${B('v','홈으로 돌아가기','home')}</div></div>`);
 case 'recs':{if(S.rec===null)return P('r',T('기록을 불러오고 있어요.'));const em=!S.rec.length;if(em)return P('r',`${BK('홈으로','home')}<div class="center" style="align-items:flex-start;text-align:left"><h1 style="font-size:54px;line-height:66px">아직 남긴 기록이 없어요.</h1><p class="ps">행동을 해보고 남기고 싶을 때만 기록해도 돼요.</p><div style="margin-top:28px">${B('p','행동카드 둘러보기','cards0')}</div></div>`);return P('r',`${BK('홈으로','home')}${T('내가 해본 작은 일','결과와 한 줄 메모를 다시 볼 수 있어요.')}<div class="split"><div class="main"><div class="pn" style="padding:33px;gap:10px">${S.rec.map((r,i)=>`<button class="sel" data-rec="${esc(r.id)}"><span class="rec-label"><b>${esc(r.cardTitle)} · ${esc(outcomes[r.outcome])}</b>${r.reflection?`<small>${esc(r.reflection)}</small>`:''}</span>${I.go}</button>`).join('')}</div></div><div class="aside">${side('고민 원문 저장 안 함','고민을 적어도, 고민 원문은 내 기록에 추가되지 않아요.')}</div></div>`)}
 case 'rd':{const r=S.sel;return P('r',`${BK('내 기록','recs')}${T(esc(r.cardTitle))}<div class="split"><div class="main"><div class="pn" style="padding:33px;gap:8px"><h3 style="font-size:19px">시도 결과</h3><p style="font-size:32px;line-height:40px">${esc(outcomes[r.outcome])}</p></div>${r.reflection?`<div class="pn memo-record"><h3>내 한 줄 메모</h3><p class="record-note">${esc(r.reflection)}</p></div>`:''}</div><div class="aside">${B('o w','기록 삭제하기','del')}</div></div>`)}
 case 'del':return P('r',`${BK('이전으로','rd')}<div class="center" style="align-items:flex-start;text-align:left"><h1 style="font-size:54px;line-height:66px">이 기록을 삭제할까요?</h1><p class="ps">삭제한 기록은 내 기록에서 사라져요.</p><div class="row3" style="margin-top:28px">${B('p','삭제하기','','data-delrec')}${B('o','취소','rd')}</div></div>`);
 case 'help':return P('',`${BK('이전으로','home')}${T(esc(S.help?.title??'지금 도움이 필요한가요?'),esc(S.helpNotice||S.help?.message||'혼자 해결하려 하지 않아도 괜찮아요.'))}${S.help?.steps?.map(step=>side(esc(step.title),esc(step.body))).join('')??''}${(S.help?.links??[]).filter(link=>link.url.startsWith('https:')).map(link=>`<a class="b o" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">${esc(link.label)}</a>`).join('')}<div class="split"><div class="main" style="display:flex;flex-direction:column;gap:20px"><div class="pn help-card" style="padding:30px"><h3 style="font-size:27px;line-height:36px">바로 위험하거나 다쳤다면</h3><p>지금 당장 위험한 상황이면 112 또는 119에 연락하거나, 가까운 어른에게 바로 알려주세요.</p><div class="help-actions"><a class="b p" href="tel:112">112 경찰</a><a class="b p" href="tel:119">119 구급·소방</a></div></div><div class="pn help-card" style="padding:30px"><h3 style="font-size:27px;line-height:36px">자살예방 상담전화 109</h3><p>죽고 싶다는 생각이나 자해 충동으로 힘들 때, 24시간 전화로 상담할 수 있어요.</p><a class="b p" href="tel:109">109에 전화하기</a></div><div class="pn help-card" style="padding:30px"><h3 style="font-size:27px;line-height:36px">청소년상담 1388</h3><p>청소년 고민을 365일 24시간 상담해요. 유선전화는 국번 없이 1388, 휴대전화는 지역번호를 붙여 1388에 전화하거나 문자 1388로 상담할 수 있어요.</p><div class="help-actions"><a class="b v" href="sms:1388">1388에 문자하기</a><a class="b o" href="https://www.1388.go.kr/" target="_blank" rel="noopener noreferrer">온라인 상담 열기 ↗</a></div></div><div class="help-note"><b>연락이 어렵다면</b><br>믿을 수 있는 보호자, 선생님, 학교 상담 선생님에게 “지금 혼자 있으면 위험할 것 같아. 같이 있어줘”라고 말해보세요. 가능하면 혼자 있지 말고 사람이 있는 곳으로 이동해요.</div><p class="help-source">연락처 및 운영 안내: <a href="https://www.mohw.go.kr/menu.es?mid=a10201010000" target="_blank" rel="noopener noreferrer">보건복지부</a> · <a href="https://www.1388.go.kr/cco/YTOSP_SC_CCI_01" target="_blank" rel="noopener noreferrer">청소년1388</a></p></div></div>`);
 }return '';
}

function render(){
 $('#app').innerHTML=(S.failure?`<div class="notice" role="alert">${esc(S.failure)} ${S.retry?B('f','다시 시도','','data-retry'):''}</div>`:'')+pcBody();
 if(S.sc==='login')mountGoogle();
}

document.addEventListener('click',event=>{
 const target=event.target.closest('button');
 if(!target)return;
 const d=target.dataset;
 if('retry' in d){const retry=S.retry;S.failure=null;S.retry=null;return retry?.();}
 S.failure=null;S.retry=null;
 if('preview' in d&&S.bootstrap?.demo?.developerLogin){S.user=true;return go('home');}
 if('topic' in d){
  resetConversation();
  return execute({action:'topic',topicId:d.topic},'/conversation',data=>showMessage(data));
 }
 if('send' in d)return message(S.text);
 if('demo' in d){S.text='학교 발표가 떨려요.';return render();}
 if('clear' in d){S.text='';return render();}
 if('recommend' in d)return recommend();
 if('reroll' in d)return execute({mode:'reroll',recommendationToken:S.recommendation.recommendationToken},'/recommendations',data=>acceptCards(data,{reroll:true}));
 if('previous' in d){S.recommendation=S.previousRecommendation;S.previousRecommendation=null;return go('cards');}
 if('reflect' in d)return execute({action:'reflect',conversationToken:S.conversationToken},'/conversation',data=>{
  go('emp');
  const box=$('#draft-box');
  box.innerHTML=`<label for="draft">마음 정리 초안</label><textarea id="draft" rows="3" maxlength="160">${esc(data.draft)}</textarea>`;
  if(S.note)$('#draft').value=S.note;
 });
 if('card' in d){
  const showCard=()=>perform(async()=>{const card=await api('/cards/'+encodeURIComponent(d.card));if(S.sc==='cards'){S.card=card;go('d');}},showCard);
  return showCard();
 }
 if('choose' in d){
  const choose=()=>perform(async()=>{
   await api('/selections',{method:'POST',body:{cardId:S.card.id,recommendationToken:S.recommendation.recommendationToken}});
   if(S.sc==='d'){S.requestId=crypto.randomUUID();go('doing');}
  },choose);
  return choose();
 }
 if('res' in d){S.res=d.res;return go('refl');}
 if('save' in d){
  const save=()=>perform(async()=>{
   const reflection=S.note.trim();
   await api('/records',{method:'POST',body:{requestId:S.requestId,cardId:S.card.id,outcome:S.res,
    recommendationToken:S.recommendation.recommendationToken,...(reflection?{reflection}:{})}});
   if(S.sc==='refl'){S.note='';go('fin');}
  },save);
  return save();
 }
 if('rec' in d){
  const detail=()=>perform(async()=>{const record=await api('/records/'+encodeURIComponent(d.rec));if(S.sc==='recs'){S.sel=record;go('rd');}},detail);
  return detail();
 }
 if('delrec' in d){
  const remove=()=>perform(async()=>{await api('/records/'+encodeURIComponent(S.sel.id),{method:'DELETE'});if(S.sc==='del'){S.sel=null;await loadRecords();}},remove);
  return remove();
 }
 if('logout' in d)return logout();
 if(d.go==='home'){resetConversation();return go('home');}
 if(d.go==='cards0')return newBrowse();
 if(d.go==='recs')return loadRecords();
 if(d.go==='help')return openHelp();
 if(d.go==='write'&&S.sc==='home')resetConversation();
 if(d.go)go(d.go);
});

document.addEventListener('input',event=>{
 const t=event.target;
 if(t.id==='tx')S.text=t.value;
 if(t.id==='synthetic')S.synthetic=t.checked;
 if(t.id==='draft'||t.id==='reflection'){
  S.note=t.value;
  const count=t.closest('.pn')?.querySelector('.tool span:last-child');
  if(count)count.textContent=`${[...S.note].length}/160`;
 }
});
window.addEventListener('popstate',event=>go(event.state?.sc??'home',{pop:true}));

async function initialise() {
 try {
  S.bootstrap=await api('/bootstrap');
  S.user=S.bootstrap.auth.signedIn;
  if(location.hash==='#help')return openHelp();
  if(S.user&&location.hash==='#recs')return loadRecords();
  go(S.user?'home':'login',{replace:true});
 }catch(error){showError(error,initialise);}
}
render();
void initialise();
