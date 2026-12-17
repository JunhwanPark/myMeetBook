import { test, expect } from '@playwright/test';
import path from 'node:path';

function fakeDrive() {
  const files = new Map();
  let sequence = 0, failMetadata = true, loseStatusResponse = true;
  async function install(context) {
    await context.addInitScript(() => {
      // Fake OAuth only in isolated test browser contexts; no real account/token.
      window.google = { accounts: { oauth2: { initTokenClient: options => ({ requestAccessToken: () => queueMicrotask(() => options.callback({ access_token: 'FAKE_TEST_TOKEN', expires_in: 3600 })) }) } } };
    });
    await context.route('https://www.googleapis.com/**', async route => {
      const request = route.request(), u = new URL(request.url());
      const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
      if (u.pathname.endsWith('/about')) return json({ user: { permissionId: 'fictional-account', emailAddress: 'demo@example.invalid' } });
      if (u.pathname.endsWith('/generateIds')) return json({ ids: Array.from({ length: Number(u.searchParams.get('count')) }, () => `generated-${++sequence}`) });
      if (u.pathname.includes('/upload/')) {
        const boundary = request.headers()['content-type'].split('boundary=')[1];
        const parts = request.postDataBuffer().toString('utf8').split(`--${boundary}`);
        const metadata = JSON.parse(parts[1].split('\r\n\r\n')[1].trim());
        if (files.has(metadata.id)) return json({ error: { message: 'Already exists' } }, 409);
        if (metadata.appProperties.mymeetbook === 'meeting-v1' && failMetadata) { failMetadata = false; return json({ error: { message: 'Simulated offline/server failure' } }, 503); }
        const data = parts[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
        files.set(metadata.id, { ...metadata, data, modifiedTime: new Date().toISOString(), createdTime: new Date().toISOString() });
        if (metadata.appProperties.mymeetbook === 'status-v1' && loseStatusResponse) { loseStatusResponse = false; return route.abort('connectionfailed'); }
        return json({ id: metadata.id });
      }
      if (u.pathname.endsWith('/files') && request.method() === 'POST') {
        const file = { ...request.postDataJSON(), id: `folder-${++sequence}`, modifiedTime: new Date().toISOString() };
        files.set(file.id, file); return json({ id: file.id });
      }
      if (u.pathname.endsWith('/files')) {
        const q = u.searchParams.get('q'); let list = [...files.values()];
        if (q.includes("value='root-v1'")) list = list.filter(f => f.appProperties.mymeetbook === 'root-v1');
        else {
          const parent = q.match(/'([^']+)' in parents/)?.[1];
          list = list.filter(f => f.parents?.includes(parent));
          if (q.includes("value='status-v1'")) list = list.filter(f => ['meeting-v1', 'status-v1'].includes(f.appProperties.mymeetbook));
          else list = list.filter(f => f.appProperties.mymeetbook === 'meeting-v1');
          const key = q.match(/key='key' and value='([^']+)'/)?.[1];
          if (key) list = list.filter(f => f.appProperties.key === key);
        }
        return json({ files: list.map(({ data, ...file }) => file) });
      }
      const file = files.get(decodeURIComponent(u.pathname.split('/').at(-1)));
      if (!file) return json({ error: { message: 'Not found' } }, 404);
      if (u.searchParams.get('alt') === 'media') return route.fulfill({ status: 200, body: file.data });
      return json(file);
    });
  }
  return { files, install };
}
async function connect(page) {
  await page.goto('./');
  await expect(page.locator('.sync-line')).toContainText('이 브라우저에 저장됨');
  await page.getByRole('button', { name: 'Google 연결', exact: true }).click();
  await page.locator('[name="clientId"]').fill('fictional-test.apps.googleusercontent.com');
  await page.getByRole('button', { name: 'Google 계정 선택하여 연결' }).click();
  await expect(page.locator('.sync-line')).toContainText('Google Drive 연결 완료');
  await expect(page.locator('.meeting-card')).toHaveCount(0);
}

test('mock Drive: phone import, failed save retry, PC completion, return refresh and no silent duplicates', async ({ page, context, browser }, testInfo) => {
  const drive = fakeDrive(); await drive.install(context); await connect(page);
  await page.locator('#html-file').setInputFiles(path.resolve('examples/legacy-meeting.html'));
  await page.getByRole('button', { name: '내 Drive에 저장', exact: true }).click();
  await expect(page.locator('.pending-banner')).toBeVisible();
  await expect(page.locator('.sync-line')).not.toContainText('저장 완료');
  await page.getByRole('button', { name: '저장 재시도' }).click();
  await expect(page.locator('.sync-line')).toContainText('Drive에 저장 완료');
  expect([...drive.files.values()].filter(f => f.appProperties.mymeetbook === 'original-v1')).toHaveLength(1);
  const pcContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    await drive.install(pcContext); const pc = await pcContext.newPage();
    // Explicit URL because new browser contexts do not inherit Playwright's baseURL.
    await pc.goto('http://127.0.0.1:5173/myMeetBook/');
    await pc.getByRole('button', { name: 'Google 연결', exact: true }).click();
    await pc.locator('[name="clientId"]').fill('fictional-test.apps.googleusercontent.com');
    await pc.getByRole('button', { name: 'Google 계정 선택하여 연결' }).click();
    await expect(pc.locator('.sync-line')).toContainText('Google Drive 연결 완료');
    await pc.locator('.meeting-card').click();
    await pc.locator('.detail-pane [data-status="action-1"]').selectOption('완료');
    await expect(pc.locator('.pending-banner')).toBeVisible();
    await expect(pc.locator('.save-feedback')).toBeVisible();
    await pc.getByRole('button', { name: '저장 재시도' }).click();
    await expect(pc.locator('.sync-line')).toContainText('Drive에 저장 완료');
    expect([...drive.files.values()].filter(f => f.appProperties.mymeetbook === 'status-v1')).toHaveLength(1);
    // Time passage is simulated; no polling or wall-clock sleep.
    await page.clock.install(); await page.clock.fastForward(2000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('.detail-pane [data-status="action-1"]')).toHaveValue('완료');
    await page.getByRole('button', { name: '원본 열기' }).click();
    await expect(page.frameLocator('#original-frame').locator('h1')).toHaveText('전원 모듈 평가 미팅 (가상)');
    await page.getByRole('button', { name: '닫기', exact: true }).click();
    await page.locator('#html-file').setInputFiles(path.resolve('examples/legacy-meeting.html'));
    await expect(page.locator('.sync-line')).toContainText('이미 등록');
    expect([...drive.files.values()].filter(f => f.appProperties.mymeetbook === 'meeting-v1')).toHaveLength(1);
    await page.screenshot({ path: `test-results/${testInfo.project.name}-drive.png`, fullPage: true });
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
  await expect(page.locator('.sync-line')).toContainText('Drive 변경 사항 확인됨');
  expect(await chooser.element().evaluate(input => input.isConnected)).toBe(true);
  await chooser.setFiles(path.resolve('examples/legacy-meeting.html'));
  await expect(page.locator('#import-form')).toBeVisible();
  await expect(page.locator('[name="title"]')).toHaveValue('전원 모듈 평가 미팅 (가상)');
});
