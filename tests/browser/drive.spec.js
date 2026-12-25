import { test, expect } from '@playwright/test';
import path from 'node:path';

import { fakeDrive } from '../helpers/drive.js';
async function connect(page) {
  await page.goto('./');
  await expect(page.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
  await expect(page.locator('.meeting-card')).toHaveCount(0);
}

test('mock Drive: phone import, failed save retry, PC completion, return refresh and no silent duplicates', async ({ page, context, browser }, testInfo) => {
  const drive = fakeDrive(); await drive.install(context); await connect(page);
  await page.locator('#html-file').setInputFiles(path.resolve('examples/legacy-meeting.html'));
  await page.getByRole('button', { name: '내 Drive에 저장', exact: true }).click();
  await expect(page.locator('.header-actions [data-command="retry"]')).toBeVisible();
  await expect(page.locator('#app-toast')).not.toContainText('저장 완료');
  await page.getByRole('button', { name: '저장 재시도' }).click();
  await expect(page.locator('#app-toast')).toContainText('Drive에 저장 완료');
  expect([...drive.files.values()].filter(f => f.appProperties.mymeetbook === 'original-v1')).toHaveLength(1);
  const pcContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    await drive.install(pcContext); const pc = await pcContext.newPage();
    // Explicit URL because new browser contexts do not inherit Playwright's baseURL.
    await pc.goto('http://127.0.0.1:5173/myMeetBook/');
    await expect(pc.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
    await pc.locator('.meeting-card').click();
    await expect(pc.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('전원 모듈 평가 미팅 (가상)');
    await pc.clock.install();
    await pc.getByRole('button', { name: '액션 관리', exact: true }).click();
    await pc.locator('#actions-management [data-status="action-1"]').selectOption('완료');
    await expect(pc.locator('#actions-management')).toContainText('저장 미완료');
    await expect(pc.locator('#app-toast')).toContainText('저장 미완료');
    await expect(pc.locator('.workspace-top')).toBeHidden();
    await pc.clock.fastForward(6500);
    await expect(pc.locator('#app-toast')).toHaveCount(0);
    expect(await pc.evaluate(() => JSON.parse(localStorage.getItem('mymeetbook.pending.v1')).kind)).toBe('status');
    await pc.locator('dialog').getByRole('button', { name: '저장 재시도' }).click();
    await expect(pc.locator('#app-toast')).toContainText('Drive에 저장 완료');
    expect([...drive.files.values()].filter(f => f.appProperties.mymeetbook === 'status-v1')).toHaveLength(1);
    // Time passage is simulated; no polling or wall-clock sleep.
    await page.clock.install(); await page.clock.fastForward(2000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('#app-toast')).toContainText('Drive 변경 사항 확인됨');
    await page.getByRole('button', { name: '액션 관리', exact: true }).click();
    await expect(page.locator('#actions-management [data-status="action-1"]')).toHaveValue('완료');
    await page.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(page.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('전원 모듈 평가 미팅 (가상)');
    await page.locator('#html-file').setInputFiles(path.resolve('examples/legacy-meeting.html'));
    await expect(page.locator('#app-toast')).toContainText('이미 등록');
    expect([...drive.files.values()].filter(f => f.appProperties.mymeetbook === 'meeting-v1')).toHaveLength(1);
    await page.screenshot({ path: `test-results/${testInfo.project.name}-drive.png`, fullPage: true });
    await page.goBack();
    await expect(page.locator('.list-pane')).toBeVisible();
    await expect(page.locator('.login-screen')).toHaveCount(0);
  } finally { await pcContext.close(); }
});

test('Drive file chooser survives return-to-app refresh before delivering the selected file', async ({ page, context }) => {
  const drive = fakeDrive(); await drive.install(context); await connect(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '＋ HTML 가져오기', exact: true }).click();
  const chooser = await chooserPromise;
  // A native picker returns focus before it delivers input/change on some devices.
  await page.clock.install(); await page.clock.fastForward(2000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#app-toast')).toContainText('Drive 변경 사항 확인됨');
  expect(await chooser.element().evaluate(input => input.isConnected)).toBe(true);
  await chooser.setFiles(path.resolve('examples/legacy-meeting.html'));
  await expect(page.locator('#import-form')).toBeVisible();
  await expect(page.locator('[name="title"]')).toHaveValue('전원 모듈 평가 미팅 (가상)');
});
