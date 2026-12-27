import { test, expect } from '@playwright/test';
import { fakeDrive } from '../helpers/drive.js';
import { GOOGLE_CLIENT_ID } from '../../config.js';

test('startup shows a compact connection indicator until Drive is ready', async ({ page, context }, testInfo) => {
  const drive = fakeDrive(); await drive.install(context);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('https://www.googleapis.com/drive/v3/about?**', async route => {
    await gate;
    await route.fallback();
  });
  try {
    await page.goto('./');
    await expect(page.locator('.connection-progress')).toContainText('Google Drive에 연결하고 있습니다');
    await expect(page.locator('.connection-progress')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('.login-screen,.list-pane,[data-command="import"]')).toHaveCount(0);
    expect((await page.locator('.app-header').boundingBox()).height).toBe(56);
    await page.screenshot({ path: `test-results/${testInfo.project.name}-connecting.png`, fullPage: true });
  } finally { release(); }
  await expect(page.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
  await expect(page.locator('.connection-progress,.login-screen')).toHaveCount(0);
  await expect(page.locator('.list-pane')).toBeVisible();
});

test('automatic Google connection restores after reload without another OAuth request', async ({ page, context }, testInfo) => {
  const drive = fakeDrive(); await drive.install(context);
  await page.goto('./');
  await expect(page.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
  expect(await page.evaluate(() => window.__authRequests)).toEqual([{ prompt: '', hint: '' }]);
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => localStorage.getItem(key).includes('FAKE_TEST_TOKEN')))).toBe(false);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('mymeetbook.auth.v1')).token)).toBe('FAKE_TEST_TOKEN');
  await page.reload();
  await expect(page.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
  expect(await page.evaluate(() => window.__authRequests)).toEqual([]);
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(30, 30, 30)');
  await expect(page.locator('.app-header')).toHaveCSS('background-color', 'rgb(37, 37, 38)');
  await page.screenshot({ path: `test-results/${testInfo.project.name}-dark-home.png`, fullPage: true });
});

test('blocked automatic login gates the app, then manual login recovers and logout clears the session', async ({ page, context }, testInfo) => {
  const drive = fakeDrive({ authMode: 'blocked' }); await drive.install(context);
  await page.goto('./');
  await expect(page.locator('.login-error')).toContainText('차단');
  await expect(page.locator('[data-command="import"],.navigation,.meeting-card')).toHaveCount(0);
  await expect(page.locator('.login-screen')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('mymeetbook.demo.v1'))).toBeNull();
  await page.screenshot({ path: `test-results/${testInfo.project.name}-login.png`, fullPage: true });
  await page.evaluate(() => { window.__authMode = 'success'; });
  await page.getByRole('button', { name: 'Google로 로그인', exact: true }).click();
  await expect(page.locator('#app-toast')).toContainText('Google Drive 연결 완료');
  await page.getByRole('button', { name: '계정', exact: true }).click();
  await page.locator('dialog').getByRole('button', { name: '로그아웃', exact: true }).click();
  await expect(page.locator('.login-screen')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('mymeetbook.auth.v1'))).toBeNull();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Google로 로그인', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.__authRequests)).toEqual([]);
});

test('denied consent keeps the app locked and does not create a Drive folder', async ({ page, context }) => {
  const drive = fakeDrive({ authMode: 'denied' }); await drive.install(context);
  await page.goto('./');
  await expect(page.locator('.login-error')).toContainText('권한 승인');
  await expect(page.locator('.list-pane,.navigation')).toHaveCount(0);
  expect(drive.files.size).toBe(0);
});

test('expired sessions are renewed on app return without timers or a forced account selector', async ({ page, context }) => {
  const drive = fakeDrive(); await drive.install(context); await page.goto('./');
  await expect(page.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
  await page.clock.install(); await page.clock.fastForward(3600000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => page.evaluate(() => window.__authRequests.length)).toBe(2);
  await expect(page.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
  expect(await page.evaluate(() => window.__authRequests[1])).toEqual({ prompt: '', hint: 'demo@example.invalid' });
});

test('a revoked cached token is discarded and automatic authorization is retried once', async ({ page, context }) => {
  const drive = fakeDrive(); await drive.install(context);
  await context.addInitScript(id => {
    sessionStorage.setItem('mymeetbook.auth.v1', JSON.stringify({ token: 'REVOKED_FAKE_TOKEN', clientId: id, expiresAt: Date.now() + 3600000 }));
  }, GOOGLE_CLIENT_ID);
  await page.goto('./');
  await expect(page.locator('#app-toast')).toContainText('Google Drive 자동 연결 완료');
  expect(await page.evaluate(() => window.__authRequests.length)).toBe(1);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('mymeetbook.auth.v1')).token)).toBe('FAKE_TEST_TOKEN');
});
