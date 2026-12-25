import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
const sample = path.resolve('examples/legacy-meeting.html');
const structured = path.resolve('examples/sample-meeting.html');
async function ready(page) {
  await page.goto('./?demo=1');
  await expect(page.locator('#app-toast')).toContainText('이 브라우저에 저장됨');
}
async function importLegacy(page) {
  await page.locator('#html-file').setInputFiles(sample);
  await expect(page.locator('#import-form')).toBeVisible();
  await expect(page.locator('[name="customer"]')).toHaveValue('샘플 고객 B (가상)');
  await expect(page.locator('[name="actions.0.owner"]')).toHaveValue('');
  await expect(page.locator('[name="actions.0.due"]')).toHaveValue('');
  await expect(page.locator('[name="actions.0.status"]')).toHaveValue('');
  await page.getByRole('button', { name: '이 브라우저에 저장', exact: true }).click();
  await expect(page.locator('#app-toast')).toContainText('저장 완료');
}
test('import review, deduplication, status persistence, source and Chinese search', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await ready(page);
  await expect(page.locator('.meeting-card').first()).toContainText('온도 센서 적용 검토');
  await expect(page.locator('.meeting-card').first()).not.toContainText('UART로 1차 평가를 진행한다.');
  await expect(page.locator('.list-pane').getByRole('heading', { name: /챙길 일/ })).toHaveCount(0);
  await page.locator('#html-file').setInputFiles(structured);
  await expect(page.locator('#app-toast')).toContainText('이미 등록');
  if (await page.getByRole('button', { name: '← 목록' }).isVisible()) await page.getByRole('button', { name: '← 목록' }).click();
  await importLegacy(page);
  await expect(page.locator('.reader-caption h2')).toHaveText('전원 모듈 평가 미팅 (가상)');
  await expect(page.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('전원 모듈 평가 미팅 (가상)');
  await expect(page.locator('.detail-section')).toHaveCount(0);
  await page.getByRole('button', { name: '액션 관리', exact: true }).click();
  await page.locator('#actions-management [data-status="action-1"]').selectOption('완료');
  await expect(page.locator('#app-toast')).toContainText('저장 완료');
  await page.getByRole('button', { name: '닫기', exact: true }).click();
  await page.reload();
  await expect(page.locator('#app-toast')).toContainText('이 브라우저에 저장됨');
  await expect(page.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('전원 모듈 평가 미팅 (가상)');
  await page.goBack();
  await expect(page.locator('.list-pane')).toBeVisible();
  await page.locator('#search-input').fill('纹波');
  await expect(page.locator('.meeting-card')).toHaveCount(1);
  await page.locator('.meeting-card').click();
  await page.getByRole('button', { name: '액션 관리', exact: true }).click();
  await expect(page.locator('#actions-management [data-status="action-1"]')).toHaveValue('완료');
  await page.getByRole('button', { name: '닫기', exact: true }).click();
  const frame = page.frameLocator('#meeting-content-frame');
  await expect(frame.locator('h1')).toHaveText('전원 모듈 평가 미팅 (가상)');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'HTML 내려받기', exact: false }).click();
  const download = await downloadPromise;
  expect(fs.readFileSync(await download.path())).toEqual(fs.readFileSync(sample));
  await page.locator('#html-file').setInputFiles(sample);
  await expect(page.locator('#app-toast')).toContainText('이미 등록');
  const count = await page.evaluate(() => JSON.parse(localStorage.getItem('mymeetbook.demo.v1')).meetings.length);
  expect(count).toBe(2); expect(errors).toEqual([]);
});
test('unrecognized or invalid structured HTML remains importable without invented metadata', async ({ page }) => {
  await ready(page);
  await page.locator('#html-file').setInputFiles({ name: 'unknown.html', mimeType: 'text/html', buffer: Buffer.from('<h1>가상 무형식</h1><p>仅保留原文。</p><script type="application/json" id="mymeetbook-data">broken</script>') });
  await expect(page.locator('.info-banner').first()).toContainText('JSON을 읽지 못했습니다');
  await expect(page.locator('[name="customer"]')).toHaveValue('');
  await expect(page.locator('[data-kind]')).toHaveCount(0);
  await page.getByRole('button', { name: '이 브라우저에 저장', exact: true }).click();
  await expect(page.locator('.reader-caption h2')).toHaveText('가상 무형식');
});
test('malicious HTML cannot execute scripts, submit, navigate or load remote resources', async ({ page }) => {
  await ready(page);
  const hostile = '<!doctype html><meta http-equiv="refresh" content="0;url=https://attacker.invalid/refresh"><base href="https://attacker.invalid"><style>@import "https://attacker.invalid/css";</style><h1 onclick="parent.pwned=1">가상 안전성 테스트</h1><script>parent.pwned=1;fetch("https://attacker.invalid/script")</script><img src="https://attacker.invalid/image" onerror="parent.pwned=1"><iframe src="https://attacker.invalid/frame"></iframe><svg><image href="https://attacker.invalid/svg"/></svg><form action="https://attacker.invalid/form"><button>submit</button></form><a href="javascript:parent.pwned=1">위험 링크</a><div style="background:url(https://attacker.invalid/bg)">문장</div><p>中文原文</p>';
  const requests = [];
  // Chromium can report CSP-blocked requests as request events. Routing runs
  // only when a request gets past CSP, so assert that none reach the network.
  await page.route('**://attacker.invalid/**', route => { requests.push(route.request().url()); return route.abort(); });
  await page.locator('#html-file').setInputFiles({ name: 'hostile.html', mimeType: 'text/html', buffer: Buffer.from(hostile) });
  await page.getByRole('button', { name: '원본 미리보기' }).click();
  await expect(page.locator('.preview-dialog')).toBeVisible();
  const frame = page.frameLocator('.preview-dialog iframe');
  await expect(frame.locator('h1')).toHaveText('가상 안전성 테스트');
  await expect(frame.locator('script,img,iframe,svg,form,link,base')).toHaveCount(0);
  await expect(frame.locator('a')).not.toHaveAttribute('href');
  await expect(frame.locator('h1')).not.toHaveAttribute('onclick');
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  expect(requests).toEqual([]);
});
test('the single list searches and filters meetings, then restores both after fullscreen reading', async ({ page }, testInfo) => {
  await ready(page); await importLegacy(page);
  await page.getByRole('button', { name: '← 목록' }).click();
  await page.locator('#customer-filter').selectOption('샘플 고객 B (가상)');
  await page.locator('#search-input').fill('纹波');
  await expect(page.locator('.meeting-card')).toHaveCount(1);
  await expect(page.locator('.navigation,.sidebar')).toHaveCount(0);
  await page.locator('.meeting-card').click();
  await expect(page.frameLocator('#meeting-content-frame').locator('body')).toContainText('최종 허용 리플');
  await expect(page.locator('.list-pane')).toBeHidden();
  const bounds = await page.locator('.workspace').boundingBox();
  expect(bounds.x).toBe(0); expect(bounds.width).toBe(page.viewportSize().width);
  const documentBounds = await page.locator('#meeting-content-frame').boundingBox();
  expect(documentBounds.y).toBeLessThanOrEqual(64);
  expect(documentBounds.height).toBeGreaterThan(page.viewportSize().height * 0.88);
  await page.screenshot({ path: `test-results/${testInfo.project.name}-reader.png`, fullPage: true });
  await page.getByRole('button', { name: '← 목록' }).click();
  await expect(page.locator('#customer-filter')).toHaveValue('샘플 고객 B (가상)');
  await expect(page.locator('#search-input')).toHaveValue('纹波');
  await expect(page.locator('.list-pane')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `test-results/${testInfo.project.name}-customer.png`, fullPage: true });
});
test('failed local save remains pending across reload, retry is idempotent', async ({ page }) => {
  await ready(page);
  await page.locator('#html-file').setInputFiles(sample);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) { if (k === 'mymeetbook.demo.v1') throw new DOMException('Quota', 'QuotaExceededError'); return set.call(this, k, v); };
  });
  await page.getByRole('button', { name: '이 브라우저에 저장', exact: true }).click();
  await expect(page.locator('.header-actions [data-command="retry"]')).toBeVisible();
  await expect(page.locator('#app-toast')).not.toContainText('저장 완료');
  await page.reload();
  await expect(page.locator('.header-actions [data-command="retry"]')).toBeVisible();
  await page.getByRole('button', { name: '저장 재시도' }).click();
  await expect(page.locator('.header-actions [data-command="retry"]')).toHaveCount(0);
  await expect(page.locator('#app-toast')).toContainText('저장 완료');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mymeetbook.demo.v1')).meetings.length)).toBe(2);
});

test('structured JSON fields are editable before import and empty statuses are preserved', async ({ page }) => {
  await ready(page);
  const data = { schemaVersion: 1, title: '가상 구조 테스트', date: '2026-12-17', customer: '가상 고객 C', project: 'JSON', summary: '검증용', questions: [], decisions: [], actions: [{ text: '테스트 확인', owner: '', due: '', status: '', evidence: '테스트 확인', chinese: '请确认。', timestamp: '00:01:02' }] };
  await page.locator('#html-file').setInputFiles({ name: 'structured.html', mimeType: 'text/html', buffer: Buffer.from(`<h1>가상 구조 테스트</h1><p>테스트 확인</p><p>[00:01:02] 请确认。</p><script type="application/json" id="mymeetbook-data">${JSON.stringify(data)}</script>`) });
  await expect(page.locator('[name="actions.0.status"]')).toHaveValue('');
  await expect(page.locator('[name="actions.0.chinese"]')).toHaveValue('请确认。');
  await expect(page.locator('[name="project"]')).toHaveCount(0);
  await page.locator('[name="title"]').fill('확인 후 수정한 가상 제목');
  await page.locator('[name="actions.0.owner"]').fill('나');
  await page.getByRole('button', { name: '이 브라우저에 저장', exact: true }).click();
  await expect(page.locator('.reader-caption h2')).toHaveText('확인 후 수정한 가상 제목');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mymeetbook.demo.v1')).meetings.find(m => m.title === '확인 후 수정한 가상 제목').project)).toBe('JSON');
  await expect(page.frameLocator('#meeting-content-frame').locator('body')).toContainText('[00:01:02] 请确认。');
  await page.getByRole('button', { name: '액션 관리', exact: true }).click();
  await expect(page.locator('#actions-management [data-status="action-1"]')).toHaveValue('');
});

test('system Back and Forward restore the meeting list without leaving the app', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('mymeetbook.demo.v1'));
    const m = d.meetings[0];
    for (let i = 0; i < 15; i++) d.meetings.push({ ...m, id: `fictional-${i}`, title: `가상 스크롤 테스트 ${i}` });
    localStorage.setItem('mymeetbook.demo.v1', JSON.stringify(d));
  });
  await page.reload();
  await expect(page.locator('#app-toast')).toContainText('이 브라우저에 저장됨');
  await page.locator('#customer-filter').selectOption('샘플 고객 A (가상)');
  await page.locator('#search-input').fill('UART');
  await page.evaluate(() => window.scrollTo(0, 650));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(500);
  await expect(page.locator('.list-controls')).toHaveCSS('position', 'sticky');
  expect((await page.locator('.list-controls').boundingBox()).y).toBe(0);
  await expect(page.locator('#search-input')).toBeInViewport();
  await expect(page.locator('#customer-filter')).toBeInViewport();
  await expect(page.getByRole('button', { name: '＋ HTML 가져오기', exact: true })).toBeInViewport();
  const listBarHeight = (await page.locator('.list-controls').boundingBox()).height;
  expect(listBarHeight).toBe(56);
  await page.locator('.meeting-card').first().evaluate(node => node.click());
  await expect(page.locator('.detail-pane')).toBeVisible();
  expect((await page.locator('.compact-reader-bar').boundingBox()).height).toBe(listBarHeight);
  const appURL = page.url();
  await page.goBack();
  expect(page.url()).toBe(appURL);
  await expect(page.locator('.list-pane')).toBeVisible();
  await expect(page.locator('#customer-filter')).toHaveValue('샘플 고객 A (가상)');
  await expect(page.locator('#search-input')).toHaveValue('UART');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
  await page.goForward();
  await expect(page.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('온도 센서 적용 검토');
  await page.getByRole('button', { name: '← 목록' }).click();
  await expect(page.locator('.list-pane')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
});

test('the same file can be selected again after closing import review', async ({ page }) => {
  await ready(page);
  await page.locator('#html-file').setInputFiles(sample);
  await expect(page.locator('#import-form')).toBeVisible();
  await page.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.locator('#html-file')).toHaveValue('');
  await page.locator('#html-file').setInputFiles(sample);
  await expect(page.locator('#import-form')).toBeVisible();
  await expect(page.locator('[name="title"]')).toHaveValue('전원 모듈 평가 미팅 (가상)');
});


test('home starts with controls and status toast expires without moving the list', async ({ page }, testInfo) => {
  await ready(page);
  await page.clock.install();
  await expect(page.locator('.mode-note, .page-heading, .sync-line, .workspace-top')).toHaveCount(0);
  expect((await page.locator('.list-controls').boundingBox()).y).toBeLessThan(100);
  expect((await page.locator('.app-header').boundingBox()).height).toBe(56);
  expect((await page.locator('.list-controls').boundingBox()).height).toBe(56);
  const row = await page.locator('.list-controls').boundingBox();
  for (const selector of ['.import-button', '.search-box', '#customer-filter']) {
    const bounds = await page.locator(selector).boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(row.y);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(row.y + row.height);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(row.x + row.width);
  }
  expect((await page.locator('#search-input').boundingBox()).width).toBeGreaterThan(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const before = await page.locator('.meeting-calendar').boundingBox();
  await page.clock.fastForward(4500);
  await expect(page.locator('#app-toast')).toHaveCount(0);
  expect(await page.locator('.meeting-calendar').boundingBox()).toEqual(before);
  await page.locator('#search-input').fill('센서');
  await expect(page.locator('#app-toast')).toHaveCount(0);
  await page.screenshot({ path: `test-results/${testInfo.project.name}-compact-home.png`, fullPage: true });
});
