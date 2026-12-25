import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { fakeDrive } from '../helpers/drive.js';
import { normalizeMeeting } from '../../src/core.js';

function seed(drive, id, title, source) {
  const folder = { id: 'root', name: 'myMeetBook', mimeType: 'application/vnd.google-apps.folder', appProperties: { mymeetbook: 'root-v1' } };
  const meeting = { ...normalizeMeeting({ title }), id, originalFileId: `source-${id}`, createdAt: '2026-12-22T00:00:00Z' };
  drive.files.set('root', folder);
  drive.files.set(`metadata-${id}`, { id: `metadata-${id}`, parents: ['root'], appProperties: { mymeetbook: 'meeting-v1', key: id }, modifiedTime: '2026-12-22T00:00:00Z', data: JSON.stringify(meeting) });
  drive.files.set(`source-${id}`, { id: `source-${id}`, parents: ['root'], appProperties: { mymeetbook: 'original-v1', key: id }, data: source });
}

test('unstructured full HTML opens directly, retries failures and survives refresh without reload', async ({ page, context }, testInfo) => {
  const drive = fakeDrive({ failOriginalReads: 1 });
  const source = `<style>body{background:#1e1e1e;color:#d4d4d4;padding:18px}h1{color:rgb(117,190,255)}</style><h1>요약 없는 가상 회의록</h1><p>분류되지 않은 전체 본문입니다.</p><table><tr><td>표 내용도 그대로 보입니다.</td></tr></table>${'<p>긴 원문 검증용 가상 문장</p>'.repeat(60)}`;
  seed(drive, 'one', '가상 HTML 회의', source);
  await drive.install(context); await page.goto('./');
  await expect(page.locator('.sync-line')).toContainText('자동 연결 완료');
  expect(drive.originalReads).toHaveLength(0);
  await page.locator('.meeting-card').click();
  await expect(page.locator('.document-error')).toContainText('원본 조회 실패');
  await page.getByRole('button', { name: '회의록 다시 불러오기' }).click();
  const frame = page.frameLocator('#meeting-content-frame');
  await expect(frame.locator('h1')).toHaveText('요약 없는 가상 회의록');
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(117, 190, 255)');
  await expect(frame.locator('table')).toContainText('표 내용도 그대로 보입니다.');
  await expect(page.locator('.detail-section,.detail-body .summary')).toHaveCount(0);
  expect(drive.originalReads).toHaveLength(2);
  const handle = await page.locator('#meeting-content-frame').elementHandle();
  await frame.locator('body').evaluate(() => { window.readingMarker = true; window.scrollTo(0, 120); });
  await page.clock.install(); await page.clock.fastForward(2000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.sync-line')).toContainText('Drive 변경 사항 확인됨');
  expect(await handle.evaluate(node => node.isConnected)).toBe(true);
  expect(await frame.locator('body').evaluate(() => window.readingMarker)).toBe(true);
  expect(await frame.locator('body').evaluate(() => window.scrollY)).toBeGreaterThan(100);
  expect(drive.originalReads).toHaveLength(2);
  await page.screenshot({ path: `test-results/${testInfo.project.name}-full-html.png`, fullPage: true });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'HTML 내려받기', exact: false }).click();
  expect(fs.readFileSync(await (await downloadPromise).path())).toEqual(Buffer.from(source));
  expect(drive.originalReads).toHaveLength(2);
});

test('a slow previous meeting cannot replace the newly selected document', async ({ page, context }) => {
  const drive = fakeDrive();
  seed(drive, 'one', '가상 회의 1', '<h1>첫 번째 본문</h1>');
  seed(drive, 'two', '가상 회의 2', '<h1>두 번째 본문</h1>');
  await drive.install(context);
  let release;
  await page.route('**/files/source-one?alt=media', route => new Promise(resolve => { release = async () => { await route.fulfill({ status: 200, body: '<h1>첫 번째 본문</h1>' }); resolve(); }; }));
  await page.goto('./');
  await expect(page.locator('.sync-line')).toContainText('자동 연결 완료');
  await page.locator('[data-meeting="one"]').click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.getByRole('button', { name: '← 목록' }).click();
  await page.locator('[data-meeting="two"]').click();
  await expect(page.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('두 번째 본문');
  const response = page.waitForResponse(r => r.url().includes('/source-one?alt=media'));
  await release(); await response;
  await expect(page.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('두 번째 본문');
});

test('offline notices disappear as toasts without resizing or reloading the document', async ({ page, context }, testInfo) => {
  const drive = fakeDrive();
  seed(drive, 'offline', '가상 오프라인 검증', `<h1>이미 읽고 있는 회의록</h1>${'<p>오프라인에서도 보이는 저장된 본문</p>'.repeat(60)}`);
  await drive.install(context); await page.goto('./');
  await expect(page.locator('.sync-line')).toContainText('자동 연결 완료');
  await page.locator('.meeting-card').click();
  const frame = page.frameLocator('#meeting-content-frame');
  await expect(frame.locator('h1')).toHaveText('이미 읽고 있는 회의록');
  await frame.locator('body').evaluate(() => { window.readingMarker = true; window.scrollTo(0, 120); });
  const before = await page.locator('#meeting-content-frame').boundingBox();
  const reads = drive.originalReads.length;
  await page.clock.install();
  await context.setOffline(true);
  await expect(page.locator('#app-toast')).toContainText('오프라인');
  await expect(page.locator('.workspace-top')).toBeHidden();
  expect(await page.locator('#meeting-content-frame').boundingBox()).toEqual(before);
  await page.screenshot({ path: `test-results/${testInfo.project.name}-offline-toast.png`, fullPage: true });
  await page.clock.fastForward(4500);
  await expect(page.locator('#app-toast')).toHaveCount(0);
  expect(await frame.locator('body').evaluate(() => window.readingMarker)).toBe(true);
  expect(await frame.locator('body').evaluate(() => window.scrollY)).toBeGreaterThan(100);
  expect(drive.originalReads).toHaveLength(reads);
  await context.setOffline(false);
  await expect(page.locator('.sync-line')).toContainText('Drive 변경 사항 확인됨');
  expect(await page.locator('#meeting-content-frame').boundingBox()).toEqual(before);
});
