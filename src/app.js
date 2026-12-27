import { STATUSES, escapeHTML as h, hashBytes, normalizeMeeting, searchMeetings, isOverdue, localDate, validDate } from './core.js';
import { parseHTML, safeOriginalDocument } from './importer.js';
import { DemoStore } from './storage.js';
import { DriveStore, authorize, decodeHTML } from './drive.js';
import { GOOGLE_CLIENT_ID } from '../config.js';
import { readSession, rememberSession, clearSession, accountHint, explicitlySignedOut, signOut, validSession } from './auth.js';
import { OriginalDocuments } from './originals.js';
import { showToast, dismissToast } from './toast.js';
import { validMonth, shiftMonth, monthDays, meetingDateCounts } from './calendar.js';

const $ = s => document.querySelector(s);
const app = $('#app'), modal = $('#modal-root');
const PENDING = 'mymeetbook.pending.v1';
const demoMode = new URLSearchParams(location.search).get('demo') === '1';
let store = demoMode ? new DemoStore() : null, meetings = [], customer = '', query = '', selected = '';
let busy = false, loading = false, pending = null, message = '', error = '', duplicates = 0, draft = null;
let authState = demoMode ? 'demo' : 'restoring', connecting = null;
let listPosition = { pane: 0, window: 0 };
let calendarMonth = localDate().slice(0, 7), meetingDate = '';
const HISTORY_KEY = 'myMeetBook';
let returningToList = false;
let statusNotice = '';
const OFFLINE_NOTICE = '오프라인입니다. 연결 후 변경 사항을 저장하거나 최신 상태를 확인할 수 있습니다.';
// The initial list replaces the current entry; it never traps Back on the list.
if (!history.state?.[HISTORY_KEY]) history.replaceState({ ...history.state, [HISTORY_KEY]: { view: 'list' } }, '');
history.scrollRestoration = 'manual';
const originals = new OriginalDocuments(safeOriginalDocument);
try { pending = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch { error = '보류 중인 저장 기록을 읽지 못했습니다. 브라우저 저장소를 확인해 주세요.'; }
function savePending(value) {
  if (value) localStorage.setItem(PENDING, JSON.stringify(value));
  else localStorage.removeItem(PENDING);
  pending = value;
}
function displayMeetings() { return meetings.filter(m => !customer || m.customer === customer); }
function statusOptions(value) { return `<option value="" ${!value ? 'selected' : ''}>상태 미지정</option>${STATUSES.map(s => `<option ${s === value ? 'selected' : ''}>${s}</option>`).join('')}`; }
function filter() {
  const latestDates = new Map();
  for (const meeting of meetings) {
    if (!meeting.customer) continue;
    const date = validDate(meeting.date);
    const latest = latestDates.get(meeting.customer) || '';
    latestDates.set(meeting.customer, date > latest ? date : latest);
  }
  const customers = [...latestDates.keys()].sort((a, b) => latestDates.get(b).localeCompare(latestDates.get(a)) || a.localeCompare(b, 'ko'));
  return `<label class="filter-label"><span class="filter-caption">고객</span><select id="customer-filter" aria-label="고객 필터"><option value="">모든 고객</option>${customers.map(c => `<option value="${h(c)}" ${customer === c ? 'selected' : ''}>${h(c)}</option>`).join('')}</select></label>`;
}
function empty(title, description) { return `<div class="empty"><span class="empty-icon" aria-hidden="true">▥</span><h3>${h(title)}</h3><p>${h(description)}</p></div>`; }
function meetingCard(m) {
  return `<button class="meeting-card ${selected === m.id ? 'selected' : ''}" data-meeting="${m.id}"><div class="eyebrow">${h(m.customer || '고객 미지정')}<span>${h(m.date || '날짜 미지정')}</span></div><div class="meeting-card-heading"><h3>${h(m.title || '제목 없는 회의')}</h3><span aria-hidden="true">↗</span></div></button>`;
}
function calendarView(matching) {
  const counts = meetingDateCounts(matching);
  const months = [shiftMonth(calendarMonth, -1), calendarMonth].map(monthValue => {
    const [year, month] = monthValue.split('-');
    const cells = monthDays(monthValue).map(value => {
      if (!value) return '<span class="calendar-blank" aria-hidden="true"></span>';
      const count = counts.get(value.date) || 0, chosen = meetingDate === value.date;
      return `<button type="button" class="calendar-day ${count ? 'has-meetings' : ''} ${chosen ? 'chosen' : ''}" data-calendar-date="${value.date}" aria-label="${value.date} 미팅 ${count}건" aria-pressed="${chosen}" ${!count && !chosen ? 'disabled' : ''}>${value.day}</button>`;
    }).join('');
    return `<div class="calendar-month"><h2>${year}년 ${Number(month)}월</h2><div class="calendar-weekdays" aria-hidden="true">${['일','월','화','수','목','금','토'].map(day => `<span>${day}</span>`).join('')}</div><div class="calendar-grid">${cells}</div></div>`;
  }).join('');
  return `<section class="meeting-calendar" aria-label="미팅 날짜 달력"><div class="calendar-heading"><button type="button" class="text-button" data-calendar-shift="-1" aria-label="이전 달">‹</button><button type="button" class="text-button" data-calendar-shift="1" aria-label="다음 달">›</button></div><div class="calendar-months">${months}</div>${meetingDate ? '<button type="button" class="text-button calendar-reset" data-command="all-dates">전체 날짜 보기</button>' : ''}</section>`;
}
function home() {
  const matching = searchMeetings(displayMeetings(), query);
  const list = meetingDate ? matching.filter(m => m.date === meetingDate) : matching;
  const filtered = Boolean(query.trim() || customer || meetingDate);
  return `<div class="list-controls"><button class="primary import-button" data-command="import" aria-label="＋ HTML 가져오기" title="HTML 가져오기" ${busy || pending ? 'disabled' : ''}><span aria-hidden="true">＋</span><span class="import-label" aria-hidden="true"> HTML 가져오기</span></button><label class="search-box"><span aria-hidden="true">⌕</span><input id="search-input" type="search" value="${h(query)}" placeholder="고객, 제목, 기술 용어, 회의 내용 검색" aria-label="회의록 검색"></label>${filter()}</div>${calendarView(matching)}<section><div class="section-heading"><h2>${meetingDate ? `${meetingDate} 미팅` : filtered ? '검색 결과' : '미팅 목록'} <span class="count">${list.length}</span></h2><span>최근 날짜순</span></div><div class="meeting-list">${list.map(meetingCard).join('') || (filtered ? empty('검색 결과가 없습니다', '날짜·검색어·고객 필터를 변경해 보세요.') + '<button class="text-button" data-command="clear-search">검색 및 필터 초기화</button>' : empty('첫 회의록을 가져오세요', 'HTML 회의록을 가져와 고객별로 모아보세요.'))}</div></section>`;
}
function detail() {
  const m = meetings.find(m => m.id === selected);
  if (!m) return '';
  const entry = originals.entry(store, m);
  const content = entry?.state === 'ready' ? '<iframe id="meeting-content-frame" class="meeting-content-frame" title="회의록 전체 내용" sandbox="" referrerpolicy="no-referrer"></iframe>' : entry?.state === 'error' ? `<div class="document-error" role="alert"><p>${h(entry.error.message)}</p><button data-command="retry-original">회의록 다시 불러오기</button></div>` : '<div class="document-loading" role="status">회의록을 불러오고 있습니다…</div>';
  return `<div class="detail-topbar compact-reader-bar"><button class="text-button back-button" data-command="back">← 목록</button><div class="reader-caption"><h2 title="${h(m.title)}">${h(m.title)}</h2><div class="reader-meta"><span>${h(m.customer || '고객 미지정')}</span><time>${h(m.date || '날짜 미지정')}</time></div></div><div class="document-tools">${m.actions.length ? '<button class="text-button reader-tool" data-command="actions" aria-label="액션 관리" title="액션 관리"><span aria-hidden="true">✓</span><span class="tool-label">액션 관리</span></button>' : ''}<button class="text-button reader-tool" data-command="download-original" aria-label="HTML 내려받기" title="HTML 내려받기"><span aria-hidden="true">↓</span><span class="tool-label">HTML 내려받기</span></button></div></div><div class="detail-body document-body">${content}</div>`;
}
function documentViewKey() {
  const m = meetings.find(m => m.id === selected);
  return m ? `${store.identity || store.mode}:${m.id}:${m.originalFileId || ''}:${originals.entry(store, m)?.state || 'loading'}` : '';
}
function updateWorkspace(markup) {
  const template = document.createElement('template'); template.innerHTML = markup;
  if (!app.querySelector('.workspace')) { app.innerHTML = markup; return; }
  // Keep the live sandbox iframe attached during refresh/status changes so its
  // reading position survives. Detached iframes would lose their browsing context.
  for (const selector of ['.app-header', '.list-pane']) {
    const current = app.querySelector(selector), next = template.content.querySelector(selector);
    current.replaceChildren(...next.childNodes);
    current.className = next.className;
  }
  app.querySelector('.workspace').className = template.content.querySelector('.workspace').className;
  const current = app.querySelector('.detail-pane'), next = template.content.querySelector('.detail-pane');
  if (current.dataset.document !== next.dataset.document) {
    current.replaceChildren(...next.childNodes); current.dataset.document = next.dataset.document;
  }
}
function showSelectedOriginal() {
  const m = meetings.find(m => m.id === selected);
  if (!m) return;
  const entry = originals.entry(store, m);
  if (entry?.state === 'ready') {
    const frame = $('#meeting-content-frame');
    if (frame && !frame.hasAttribute('srcdoc')) frame.srcdoc = entry.html;
  } else if (!entry) {
    const activeStore = store;
    originals.load(activeStore, m).catch(e => {
      if (activeStore === store && selected === m.id && e.code === 'AUTH_REQUIRED') { error = e.message; lockSession(); }
    }).finally(() => { if (activeStore === store && selected === m.id) render(); });
  }
}
function clientId() {
  try { return GOOGLE_CLIENT_ID || localStorage.getItem('mymeetbook.clientId') || ''; } catch { return GOOGLE_CLIENT_ID; }
}
function renderLogin() {
  dismissToast(); statusNotice = '';
  const restoring = authState === 'restoring';
  if (restoring) {
    if (app.querySelector('.workspace')) {
      // Keep the current document attached while renewing the connection.
      app.inert = true;
      showToast('Google Drive에 연결하고 있습니다…', { duration: 15000 });
    } else {
      app.innerHTML = `<header class="app-header"><a class="brand" href="./" aria-label="myMeetBook 홈"><img src="./icons/app.svg" alt="" width="31" height="31"><span>myMeetBook<small>대화를 이어가는 기록</small></span></a></header><main class="connection-progress" aria-busy="true"><div role="status" aria-live="polite"><span aria-hidden="true">●</span> Google Drive에 연결하고 있습니다…</div></main>`;
    }
    return;
  }
  app.inert = false;
  app.innerHTML = `<main class="login-screen"><div class="login-window"><div class="login-titlebar"><span class="window-mark" aria-hidden="true">▥</span><span>myMeetBook</span><span class="login-private">PRIVATE WORKSPACE</span></div><div class="login-body"><img src="./icons/app.svg" width="54" height="54" alt=""><div class="eyebrow">YOUR NEXT MEETING STARTS HERE</div><h1>대화의 맥락을,<br>다음 미팅까지.</h1><p>내 Google Drive에 보관한 회의록과<br>챙길 일을 한곳에서 확인하세요.</p><div class="login-state" role="status" aria-live="polite">${restoring ? 'Google 연결을 복원하고 있습니다…' : 'Google 로그인 후 사용할 수 있습니다.'}</div>${error ? `<p class="login-error" role="alert">${h(error)}</p>` : ''}${pending ? '<p class="small muted">저장 미완료 기록이 있습니다. 저장을 시작한 계정으로 로그인하면 재시도할 수 있습니다.</p>' : ''}<button class="primary google-login" data-command="login" ${restoring ? 'disabled' : ''}><span aria-hidden="true">G</span>${restoring ? '자동 로그인 중…' : 'Google로 로그인'}</button>${!clientId() ? '<label class="client-setup">Google OAuth 클라이언트 ID<input id="setup-client-id" placeholder="…apps.googleusercontent.com" autocomplete="off"></label>' : ''}<p class="login-footnote">회의록은 내 Drive에 비공개로 저장됩니다.</p></div><div class="login-statusbar"><span>Made by June</span><span>${restoring ? 'Connecting…' : 'Sign in required'}</span></div></div></main>`;
}
async function connectGoogle({ automatic = false, selectAccount = false, force = false } = {}) {
  if (connecting || busy) return connecting;
  connecting = (async () => {
    const id = clientId();
    authState = 'restoring'; error = ''; render();
    try {
      if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id)) throw new Error('OAuth 클라이언트 ID를 설정한 뒤 로그인해 주세요.');
      let cached = !selectAccount && !force ? readSession(id) : null;
      let next, result;
      for (let attempt = 0; attempt < 2; attempt++) {
        const auth = cached || await authorize(id, { automatic, hint: selectAccount ? '' : accountHint(id), selectAccount });
        next = new DriveStore(auth);
        try { await next.init(); result = await next.load(); break; }
        catch (e) { if (cached && e.code === 'AUTH_REQUIRED') { clearSession(); cached = null; } else throw e; }
      }
      if (store?.identity !== next.identity) { selected = ''; customer = ''; query = ''; meetingDate = ''; calendarMonth = localDate().slice(0, 7); }
      store = next; meetings = result.meetings; duplicates = result.duplicates; authState = 'connected';
      rememberSession(next.auth, id, next.account);
      message = automatic ? 'Google Drive 자동 연결 완료' : 'Google Drive 연결 완료';
      closeDialog(); restoreHistoryView();
    } catch (e) { authState = 'required'; error = e.message; render(); }
  })();
  try { await connecting; } finally { connecting = null; }
}
function lockSession() {
  clearSession(); authState = 'required'; closeDialog();
}
function render(restore = true) {
  if (!['connected', 'demo'].includes(authState)) { renderLogin(); return; }
  app.inert = false;
  const oldScroll = $('.list-pane')?.scrollTop || 0;
  const detailScroll = $('.detail-pane')?.scrollTop || 0;
  const focus = document.activeElement?.id;
  const caret = focus === 'search-input' ? document.activeElement.selectionStart : null;
  const isDemo = store.mode === 'demo';
  const markup = `<header class="app-header"><a class="brand" href="./" aria-label="myMeetBook 홈"><img src="./icons/app.svg" alt="" width="31" height="31"><span>myMeetBook<small>대화를 이어가는 기록</small></span></a><div class="header-actions"><span class="connection ${isDemo ? 'demo' : ''}">${isDemo ? '가상 데이터 모드' : h(store.account?.emailAddress || 'Google Drive')}</span>${pending ? '<button class="text-button pending-retry" data-command="retry" '+(busy ? 'disabled' : '')+'>저장 재시도</button>' : ''}${!isDemo ? '<button class="text-button refresh-button" data-command="refresh" aria-label="Drive 변경 사항 확인" title="Drive 변경 사항 확인" '+(loading || busy ? 'disabled' : '')+'>↻</button>' : ''}<button class="connect-button" data-command="connect" ${busy ? 'disabled' : ''}>${isDemo ? 'Google 연결' : '계정'}</button>${!isDemo ? '<button class="text-button" data-command="demo">로그아웃</button>' : ''}</div></header><div class="shell"><main class="workspace ${selected ? 'has-detail' : ''}"><div class="panes"><div class="list-pane">${home()}<footer>myMeetBook · 기록에서 다음 미팅까지<span class="author-credit">Made by June</span></footer></div><aside class="detail-pane" data-document="${h(documentViewKey())}" aria-label="회의 상세">${detail()}</aside></div></main></div>`;
  updateWorkspace(markup);
  app.querySelector('.app-header').inert = Boolean(selected);
  if (restore) { $('.list-pane').scrollTop = oldScroll; $('.detail-pane').scrollTop = detailScroll; }
  const guideButton = document.createElement('button');
  guideButton.className = 'text-button'; guideButton.dataset.command = 'guide'; guideButton.textContent = '사용 가이드 · HTML 생성 프롬프트';
  app.querySelector('footer').prepend(guideButton, document.createElement('br'));
  if (pending && isDemo) {
    const discard = document.createElement('button');
    discard.className = 'text-button'; discard.dataset.command = 'discard'; discard.textContent = '보류된 저장 취소'; discard.disabled = busy;
    app.querySelector('footer').append(document.createElement('br'), discard);
  }
  showSelectedOriginal();
  if ($('#actions-management')) $('#actions-management').innerHTML = actionManagementContent();
  if (focus === 'search-input') { $('#search-input')?.focus({ preventScroll: true }); try { $('#search-input').setSelectionRange(caret, caret); } catch {} }
  const notice = busy ? '저장 중… 아직 저장 완료되지 않았습니다.'
    : pending ? '저장 미완료 · 재시도가 필요합니다.' + (error ? ` ${error}` : '')
    : error || (duplicates ? '동일한 HTML이 중복 업로드되어 목록에서 통합했습니다. 원본은 Drive에 유지했습니다.' : '')
    || (loading ? '변경 사항 확인 중…' : message);
  if (notice && notice !== statusNotice) showToast(notice, { retry: Boolean(pending && !busy), duration: pending ? 6000 : 4200 });
  else if (!notice && statusNotice) dismissToast();
  statusNotice = notice;
}
async function refresh({ quiet = false } = {}) {
  if (loading || busy || !store || !['connected', 'demo'].includes(authState)) return;
  const activeStore = store;
  loading = true; if (!quiet) error = ''; render();
  try {
    const data = await activeStore.load();
    if (activeStore !== store) return;
    meetings = data.meetings; duplicates = data.duplicates;
    if (selected && !meetings.some(m => m.id === selected)) selected = '';
    if (!pending) message = activeStore.mode === 'demo' ? '이 브라우저에 저장됨' : 'Drive 변경 사항 확인됨';
    error = '';
  } catch (e) { if (activeStore === store) { error = e.message; message = '최신 변경 사항을 확인하지 못했습니다. 표시된 내용은 이전 조회 결과입니다.'; if (e.code === 'AUTH_REQUIRED') lockSession(); } }
  finally { loading = false; render(); }
}
function openDialog(content, wide = false) {
  modal.innerHTML = `<dialog class="${wide ? 'wide-dialog' : ''}"><div class="dialog-head"><span>myMeetBook</span><button class="text-button" data-command="close" aria-label="닫기">✕</button></div>${content}</dialog>`;
  const dialog = modal.querySelector('dialog');
  dialog.addEventListener('close', () => { modal.innerHTML = ''; draft = null; });
  dialog.showModal();
}
function closeDialog() { modal.querySelector('dialog')?.close(); }
function guide() {
  openDialog(`<div class="dialog-content"><div class="eyebrow">QUICK START</div><h2>대화는 그대로, 준비는 빠르게.</h2><ol class="guide-steps"><li>갤럭시에서 녹음을 텍스트로 변환합니다.</li><li>ChatGPT에 생성 프롬프트와 전사 내용을 넣어 한국어 HTML을 만듭니다.</li><li>Google Drive를 연결하고 HTML을 가져옵니다.</li><li>검색하거나 고객을 선택한 뒤 회의록 전체를 읽습니다.</li></ol><p>가상 모드는 이 브라우저에서만 동작합니다. Google 연결 후에는 다른 기기에서도 같은 계정으로 연결할 수 있습니다.</p><div class="guide-links"><a href="./docs/chatgpt-prompt.md" target="_blank" rel="noopener">ChatGPT 생성 프롬프트 ↗</a><a href="./docs/format.md" target="_blank" rel="noopener">지원 JSON 형식 ↗</a><a href="./examples/sample-meeting.html" download>가상 HTML 내려받기 ↓</a></div><p class="small muted">원본 열기는 내장 CSS와 인라인 스타일을 살린 안전 보기입니다. 실행 코드와 외부 리소스는 차단합니다. 저장된 HTML 파일은 원본 그대로 내려받을 수 있습니다.</p></div>`);
}
function connectDialog() {
  if (authState !== 'connected') { connectGoogle(); return; }
  openDialog(`<div class="dialog-content"><div class="eyebrow">CONNECTED ACCOUNT</div><h2>Google Drive 연결됨</h2><p>${h(store.account?.emailAddress || 'Google 계정')}</p><p>다음 실행 시 현재 세션을 자동 복원합니다.</p>${pending ? '<p>저장 미완료 기록이 있습니다. 저장을 시작한 계정으로 연결해 재시도하세요.</p><button class="text-button" data-command="discard">보류 취소</button>' : ''}<button class="primary" data-command="switch-account">다른 Google 계정 선택</button><button class="text-button" data-command="logout">로그아웃</button></div>`);
}
function editableItems(kind, title) {
  const items = draft.meeting[kind];
  return `<section class="import-items"><div class="section-heading"><h3>${title} (${items.length})</h3><button type="button" class="text-button" data-add="${kind}">＋ 항목 추가</button></div>${items.map((v, i) => `<fieldset data-kind="${kind}" data-index="${i}"><legend>${title} ${i + 1}</legend><label>내용<textarea name="${kind}.${i}.text" required rows="2">${h(v.text)}</textarea></label>${kind === 'actions' ? `<div class="form-grid"><label>담당자<input name="${kind}.${i}.owner" value="${h(v.owner)}" placeholder="미지정"></label><label>기한<input type="date" name="${kind}.${i}.due" value="${h(v.due)}"></label></div><label>상태<select name="${kind}.${i}.status">${statusOptions(v.status)}</select></label>` : ''}<label>근거 문장<textarea name="${kind}.${i}.evidence" rows="2">${h(v.evidence)}</textarea></label><div class="form-grid"><label>중국어 원문 (원본에 있을 때만)<textarea name="${kind}.${i}.chinese" rows="2">${h(v.chinese)}</textarea></label><label>타임스탬프 (원본에 있을 때만)<input name="${kind}.${i}.timestamp" value="${h(v.timestamp)}" placeholder="미지정"></label></div><button type="button" class="text-button" data-remove="${kind}" data-index="${i}">항목 제외</button></fieldset>`).join('')}</section>`;
}
function importDialog() {
  const m = draft.meeting;
  const content = `<form id="import-form" class="dialog-content"><div class="eyebrow">IMPORT & REVIEW</div><h2>저장 전에 확인하세요.</h2><p class="small muted">${h(draft.filename)} · 원본은 수정하지 않습니다.</p>${draft.warnings.map(w => `<p class="info-banner">${h(w)}</p>`).join('')}<label>제목<input name="title" value="${h(m.title)}" required></label><div class="form-grid"><label>날짜<input type="date" name="date" value="${h(m.date)}"></label><label>고객<input name="customer" value="${h(m.customer)}" placeholder="미지정"></label></div><label>한국어 요약<textarea name="summary" rows="3">${h(m.summary)}</textarea></label>${editableItems('questions', '미해결 질문')}${editableItems('decisions', '결정 사항')}${editableItems('actions', '챙길 일')}<p class="small muted">추출되지 않은 항목은 비워 두어도 원본을 등록할 수 있습니다. 상태 미지정 액션도 챙길 일에 표시됩니다.</p><p id="import-error" class="form-error" role="alert"></p><div class="dialog-footer"><button type="button" data-command="preview-import">원본 미리보기</button><button class="primary" type="submit">${store.mode === 'demo' ? '이 브라우저에 저장' : '내 Drive에 저장'}</button></div></form>`;
  if (modal.querySelector('dialog')?.open) { modal.querySelector('dialog').innerHTML = `<div class="dialog-head"><span>myMeetBook</span><button class="text-button" data-command="close" aria-label="닫기">✕</button></div>${content}`; }
  else openDialog(content, true);
}
function collectDraft() {
  const data = new FormData($('#import-form'));
  for (const key of ['title', 'date', 'customer', 'summary']) draft.meeting[key] = data.get(key) || '';
  for (const kind of ['questions', 'decisions', 'actions']) draft.meeting[kind].forEach((v, i) => {
    for (const key of ['text', 'evidence', 'chinese', 'timestamp', ...(kind === 'actions' ? ['owner', 'due', 'status'] : [])]) v[key] = data.get(`${kind}.${i}.${key}`) || '';
  });
}
async function selectFile(file) {
  if (!file) return;
  if (!['connected', 'demo'].includes(authState)) throw new Error('Google 로그인 후 HTML을 가져올 수 있습니다.');
  if (!/\.html?$/i.test(file.name)) throw new Error('.html 또는 .htm 파일을 선택해 주세요.');
  if (file.size > 2 * 1024 * 1024) throw new Error('첫 버전은 2MB 이하 HTML을 지원합니다. 녹음·이미지를 제외한 HTML을 선택해 주세요.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const original = decodeHTML(bytes);
  const id = await hashBytes(bytes);
  if (meetings.some(m => m.id === id)) { message = '같은 파일이 이미 등록되어 있습니다. 기존 회의를 열었습니다.'; openMeeting(id); return; }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  draft = { ...parseHTML(original, file.name), id, filename: file.name, original, originalBase64: btoa(binary) };
  importDialog();
}
async function executePending() {
  if (!pending || busy) return;
  if (pending.mode !== store.mode) throw new Error(pending.mode === 'drive' ? '저장을 시작한 Google 계정으로 먼저 연결해 주세요.' : '가상 데이터 모드로 전환 후 재시도해 주세요.');
  const operation = pending;
  busy = true; error = ''; message = ''; render();
  try {
    const result = operation.kind === 'import' ? await store.saveImport(operation, savePending) : await store.saveStatus(operation, savePending);
    // Clear only after the remote write is acknowledged (or the matching ID is verified).
    savePending(null);
    message = result?.duplicate ? '같은 HTML이 이미 등록되어 있습니다. 중복 저장하지 않았습니다.' : store.mode === 'demo' ? '이 브라우저에 저장 완료' : 'Drive에 저장 완료';
  } catch (e) { error = e.message; message = '저장 미완료 · 보류 기록은 이 브라우저에 유지됩니다.'; if (e.code === 'AUTH_REQUIRED') lockSession(); }
  finally { busy = false; render(); }
  if (!pending) {
    const successMessage = message;
    await refresh();
    if (!error) {
      message = successMessage;
      if (operation.kind === 'import') openMeeting(operation.meeting.id);
      else render();
    }
  }
}
async function changeStatus(meetingId, actionId, status) {
  if (!STATUSES.includes(status)) { render(); return; }
  if (pending || busy) { render(); return; }
  const action = meetings.find(m => m.id === meetingId)?.actions.find(a => a.id === actionId);
  if (!action || action.status === status) return;
  const operation = { kind: 'status', mode: store.mode, identity: store.identity || 'demo', id: crypto.randomUUID(), at: new Date().toISOString(), meetingId, actionId, status };
  try { savePending(operation); } catch { error = '브라우저 저장 공간이 부족해 재시도 기록을 만들 수 없습니다. 상태를 변경하지 않았습니다.'; render(); return; }
  await executePending();
}
function downloadBytes(bytes, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/html' }));
  const a = document.createElement('a'); a.href = url; a.download = filename || 'meeting.html'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function actionManagementContent() {
  const m = meetings.find(m => m.id === selected);
  if (!m) return '';
  return `<div class="eyebrow">ACTION ITEMS</div><h2>액션 관리</h2><p class="small muted">${h(m.title)}</p><div class="action-save-status" role="status">${busy ? '저장 중…' : pending ? '저장 미완료 · 재시도가 필요합니다.' : h(message)}</div>${pending && !busy ? '<button data-command="retry">저장 재시도</button>' : ''}${m.actions.map(item => `<article class="detail-item"><p class="item-title">${h(item.text)}</p><div class="action-meta"><span class="${isOverdue(item) ? 'overdue' : ''}">${h(item.owner || '담당자 미지정')} · ${h(item.due || '기한 미지정')}</span><select data-status="${item.id}" data-mid="${m.id}" aria-label="${h(item.text)} 상태" ${busy || pending ? 'disabled' : ''}>${statusOptions(item.status)}</select></div></article>`).join('')}`;
}
function openActions() { openDialog(`<div id="actions-management" class="dialog-content">${actionManagementContent()}</div>`); }
function rememberPosition() { listPosition = { pane: $('.list-pane')?.scrollTop || 0, window: window.scrollY }; }
function restorePosition() { const p = listPosition; requestAnimationFrame(() => { $('.list-pane').scrollTop = p.pane; window.scrollTo(0, p.window); }); }
function historySnapshot(view, id = '') {
  return { view, id, identity: store?.identity || store?.mode || '', customer, query, meetingDate, calendarMonth, position: { ...listPosition } };
}
function openMeeting(id) {
  if (!meetings.some(m => m.id === id)) return;
  if (!selected) {
    rememberPosition();
    history.replaceState({ ...history.state, [HISTORY_KEY]: historySnapshot('list') }, '');
    history.pushState({ ...history.state, [HISTORY_KEY]: historySnapshot('reader', id) }, '');
  } else if (selected !== id) {
    history.replaceState({ ...history.state, [HISTORY_KEY]: historySnapshot('reader', id) }, '');
  }
  selected = id; render();
  $('.detail-pane').scrollTop = 0; window.scrollTo(0, 0);
}
function restoreHistoryView() {
  returningToList = false;
  if (!['connected', 'demo'].includes(authState)) { render(); return; }
  const state = history.state?.[HISTORY_KEY];
  const sameAccount = state?.identity === (store?.identity || store?.mode || '');
  if (sameAccount) {
    customer = typeof state.customer === 'string' ? state.customer : '';
    query = typeof state.query === 'string' ? state.query : '';
    meetingDate = validDate(state.meetingDate);
    calendarMonth = validMonth(state.calendarMonth) ? state.calendarMonth : localDate().slice(0, 7);
    listPosition = { pane: Number(state.position?.pane) || 0, window: Number(state.position?.window) || 0 };
  }
  selected = sameAccount && state.view === 'reader' && meetings.some(m => m.id === state.id) ? state.id : '';
  if (!selected && state?.view === 'reader') history.replaceState({ ...history.state, [HISTORY_KEY]: historySnapshot('list') }, '');
  render();
  if (selected) window.scrollTo(0, 0);
  else if (sameAccount) restorePosition();
}
function returnToList() {
  if (returningToList) return;
  if (history.state?.[HISTORY_KEY]?.view === 'reader') { returningToList = true; history.back(); }
  else { selected = ''; render(); restorePosition(); }
}
window.addEventListener('popstate', () => { closeDialog(); restoreHistoryView(); });
async function command(name) {
  if (name === 'login') {
    const configured = $('#setup-client-id')?.value.trim();
    if (configured) localStorage.setItem('mymeetbook.clientId', configured);
    await connectGoogle();
  }
  if (name === 'switch-account') { closeDialog(); await connectGoogle({ selectAccount: true, force: true }); }
  if (name === 'logout') { signOut(); store = null; meetings = []; selected = ''; customer = ''; query = ''; meetingDate = ''; calendarMonth = localDate().slice(0, 7); error = ''; message = ''; authState = 'required'; history.replaceState({ ...history.state, [HISTORY_KEY]: { view: 'list' } }, ''); closeDialog(); render(); }
  if (name === 'guide') guide();
  if (name === 'connect') connectDialog();
  if (name === 'close') closeDialog();
  if (name === 'import' && !pending && !busy) { rememberPosition(); $('#html-file').click(); }
  if (name === 'refresh') await refresh();
  if (name === 'retry') await executePending();
  if (name === 'discard' && !busy) {
    if (!confirm('저장 재시도 기록을 취소할까요? 이미 Drive에 도착한 원본이나 기록은 삭제하지 않습니다. 같은 HTML을 다시 가져오면 중복을 확인합니다.')) return;
    savePending(null); error = ''; message = '보류 기록을 취소했습니다.'; await refresh();
  }
  if (name === 'demo' && !busy) await command('logout');
  if (name === 'actions') openActions();
  if (name === 'retry-original') {
    const m = meetings.find(m => m.id === selected);
    if (m) { originals.forget(store, m); render(); }
  }
  if (name === 'download-original') {
    const m = meetings.find(m => m.id === selected), activeStore = store;
    if (m) { const entry = await originals.load(activeStore, m); if (activeStore === store) downloadBytes(entry.bytes, m.filename); }
  }
  if (name === 'clear-search') { query = ''; customer = ''; meetingDate = ''; calendarMonth = localDate().slice(0, 7); render(false); }
  if (name === 'all-dates') { meetingDate = ''; render(false); }
  if (name === 'back') returnToList();
  if (name === 'preview-import') {
    collectDraft();
    const preview = document.createElement('dialog'); preview.className = 'wide-dialog preview-dialog';
    const close = document.createElement('button'); close.textContent = '← 가져오기 확인으로'; close.className = 'text-button'; close.addEventListener('click', () => preview.close());
    const frame = document.createElement('iframe'); frame.setAttribute('sandbox', ''); frame.referrerPolicy = 'no-referrer'; frame.title = '가져올 원본 안전 보기'; frame.srcdoc = safeOriginalDocument(draft.original);
    preview.append(close, frame); modal.append(preview); preview.addEventListener('close', () => preview.remove()); preview.showModal();
  }
}
document.addEventListener('click', async event => {
  try {
    const day = event.target.closest('[data-calendar-date]');
    if (day && !day.disabled && validDate(day.dataset.calendarDate)) { meetingDate = meetingDate === day.dataset.calendarDate ? '' : day.dataset.calendarDate; render(false); }
    const month = event.target.closest('[data-calendar-shift]');
    if (month) { calendarMonth = shiftMonth(calendarMonth, Number(month.dataset.calendarShift)); meetingDate = ''; render(false); }
    const meetingButton = event.target.closest('[data-meeting]');
    if (meetingButton) openMeeting(meetingButton.dataset.meeting);
    const cmd = event.target.closest('[data-command]'); if (cmd && !cmd.disabled) await command(cmd.dataset.command);
    const add = event.target.closest('[data-add]');
    if (add && draft) { collectDraft(); draft.meeting[add.dataset.add].push({ text: '', evidence: '', chinese: '', timestamp: '', owner: '', due: '', status: '' }); importDialog(); }
    const remove = event.target.closest('[data-remove]');
    if (remove && draft) { collectDraft(); draft.meeting[remove.dataset.remove].splice(Number(remove.dataset.index), 1); importDialog(); }
  } catch (e) { error = e.message; render(); }
});
document.addEventListener('change', async event => {
  try {
    if (event.target.id === 'html-file') {
      const file = event.target.files[0];
      // Keep the picker outside render(), and reset it so the same file can be retried.
      event.target.value = '';
      if (connecting) await connecting;
      await selectFile(file);
    }
    if (event.target.id === 'customer-filter') { customer = event.target.value; selected = ''; render(false); }
    if (event.target.dataset.status) await changeStatus(event.target.dataset.mid, event.target.dataset.status, event.target.value);
  } catch (e) { error = e.message; render(); }
});
document.addEventListener('input', event => {
  if (event.target.id !== 'search-input') return;
  query = event.target.value;
  meetingDate = '';
  if (query.trim()) {
    const latest = searchMeetings(displayMeetings(), query).reduce((date, meeting) => {
      const candidate = validDate(meeting.date);
      return candidate > date ? candidate : date;
    }, '');
    if (latest) calendarMonth = latest.slice(0, 7);
  }
  render();
});
document.addEventListener('submit', async event => {
  event.preventDefault();
  if (event.target.id === 'import-form') {
    try {
      if (pending || busy) throw new Error('보류된 저장을 먼저 완료해 주세요.');
      collectDraft();
      const operation = { kind: 'import', mode: store.mode, identity: store.identity || 'demo', meeting: { ...normalizeMeeting(draft.meeting), title: draft.meeting.title.trim(), id: draft.id, createdAt: new Date().toISOString(), filename: draft.filename, searchText: draft.searchText, metadataFileId: 'demo' }, original: draft.original, originalBase64: draft.originalBase64 };
      if (!operation.meeting.title) throw new Error('제목을 입력해 주세요.');
      try { savePending(operation); } catch { throw new Error('브라우저 저장 공간이 부족해 재시도 기록을 만들지 못했습니다. 원본을 저장하지 않았습니다.'); }
      closeDialog(); await executePending();
    } catch (e) { if ($('#import-error')) $('#import-error').textContent = e.message; else { error = e.message; render(); } }
  }
});
// Refresh only on user return, never on an interval or scheduled server call.
let lastReturn = 0;
function onReturn() {
  if (document.visibilityState !== 'visible' || Date.now() - lastReturn < 1500 || busy || loading || connecting || modal.querySelector('dialog[open]')) return;
  lastReturn = Date.now();
  if (authState === 'connected' && !validSession({ ...store.auth, clientId: clientId() }, clientId())) connectGoogle({ automatic: true });
  else refresh({ quiet: true });
}
document.addEventListener('visibilitychange', onReturn);
window.addEventListener('focus', onReturn);
window.addEventListener('storage', e => { if (e.key === 'mymeetbook.demo.v1' && store?.mode === 'demo') refresh({ quiet: true }); });
window.addEventListener('online', () => {
  if (error === OFFLINE_NOTICE) { error = ''; dismissToast(); render(); }
  lastReturn = 0; onReturn();
});
window.addEventListener('offline', () => { if (store?.mode === 'drive') { error = OFFLINE_NOTICE; message = ''; render(); } });
window.addEventListener('beforeunload', event => { if (busy) { event.preventDefault(); event.returnValue = ''; } });
render();
if (demoMode) {
  try { await store.seed(); await refresh(); restoreHistoryView(); } catch (e) { error = e.message; render(); }
} else if (explicitlySignedOut()) { authState = 'required'; render(); }
else await connectGoogle({ automatic: true });
