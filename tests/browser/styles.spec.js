import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('embedded styles, inline styles, selectors and responsive layout survive preview and saved original', async ({ page }, testInfo) => {
  const source = fs.readFileSync(path.resolve('examples/styled-meeting.html'));
  await page.goto('./?demo=1');
  await expect(page.locator('.sync-line')).toContainText('이 브라우저에 저장됨');
  await page.locator('#html-file').setInputFiles({ name: 'styled-meeting.html', mimeType: 'text/html', buffer: source });
  await page.getByRole('button', { name: '원본 미리보기' }).click();
  const preview = page.frameLocator('.preview-dialog iframe');
  await expect(preview.locator('#meeting-title')).toHaveCSS('color', 'rgb(23, 50, 77)');
  await expect(preview.locator('.callout')).toHaveCSS('font-weight', '600');
  await expect(preview.locator('.callout')).toHaveCSS('color', 'rgb(36, 92, 88)');
  await expect(preview.locator('.callout')).toHaveCSS('border-left-width', '4px');
  await expect(preview.locator('th').first()).toHaveCSS('background-color', 'rgb(23, 50, 77)');
  await expect(preview.locator('.grid')).toHaveCSS('display', 'grid');
  await expect(preview.locator('#meeting-title')).toHaveCSS('font-size', testInfo.project.name === 'mobile' ? '23px' : '28px');
  await page.getByRole('button', { name: '← 가져오기 확인으로' }).click();
  await page.getByRole('button', { name: '이 브라우저에 저장', exact: true }).click();
  await expect(page.locator('.sync-line')).toContainText('저장 완료');
  await expect(page.frameLocator('#meeting-content-frame').locator('#meeting-title')).toHaveCSS('color', 'rgb(23, 50, 77)');
  await expect(page.frameLocator('#meeting-content-frame').locator('.callout')).toHaveCSS('font-weight', '600');
  await page.getByRole('button', { name: '크게 보기' }).click();
  const original = page.frameLocator('#original-frame');
  await expect(original.locator('#meeting-title')).toHaveCSS('color', 'rgb(23, 50, 77)');
  await expect(original.locator('.callout')).toHaveCSS('font-weight', '600');
  await page.screenshot({ path: `test-results/${testInfo.project.name}-styled-original.png`, fullPage: true });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '원본 HTML 내려받기' }).click();
  expect(fs.readFileSync(await (await downloadPromise).path())).toEqual(source);
});

test('CSS renders but external CSS, fonts, URLs and script execution remain blocked', async ({ page }) => {
  await page.goto('./?demo=1');
  await expect(page.locator('.sync-line')).toContainText('이 브라우저에 저장됨');
  const attempts = [];
  await page.route('**/*style-attack*', route => { attempts.push(route.request().url()); return route.abort(); });
  const source = `<!doctype html><html><head>
    <base href="https://style-attack.invalid/">
    <meta http-equiv="refresh" content="0;url=https://style-attack.invalid/redirect">
    <link rel="stylesheet" href="https://style-attack.invalid/style.css">
    <link rel="preconnect" href="https://style-attack.invalid/">
    <style>
      @import url('https://style-attack.invalid/import.css');
      @import url('/myMeetBook/style-attack-local.css');
      @font-face { font-family: Attack; src: url('https://style-attack.invalid/font.woff2'); }
      :root { --remote: url('https://style-attack.invalid/variable'); }
      h1 { color: rgb(9, 99, 88) !important; }
      #attack { font-family: Attack, serif; background-image: var(--remote); cursor: url('https://style-attack.invalid/cursor'), auto; }
      #attack::before { content: url('https://style-attack.invalid/content'); }
      .escaped { background: u\\72l('https://style-attack.invalid/escaped'); }
      .image-set { background-image: image-set('https://style-attack.invalid/set.png' 1x); }
      .local-url { background-image: url('/myMeetBook/style-attack-image'); }
      .data-url { background-image: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>'); }
    </style></head><body>
    <h1 onclick="parent.pwned=1">가상 CSS 안전성 테스트</h1>
    <p id="attack" style="padding: 17px; color: rgb(22, 33, 44)">중국어 原文</p>
    <div class="escaped">A</div><div class="image-set">B</div><div class="local-url">C</div><div class="data-url">D</div>
    <script>parent.pwned=1;fetch('https://style-attack.invalid/script')</script>
    <script src="/myMeetBook/style-attack-script.js"></script>
    <img src="https://style-attack.invalid/image" onerror="parent.pwned=1">
    <iframe src="https://style-attack.invalid/frame"></iframe>
    <a href="javascript:parent.pwned=1" ping="https://style-attack.invalid/ping" target="_top">링크</a>
    <form action="https://style-attack.invalid/form"><input autofocus><button>보내기</button></form>
    </body></html>`;
  await page.locator('#html-file').setInputFiles({ name: 'css-security.html', mimeType: 'text/html', buffer: Buffer.from(source) });
  await page.getByRole('button', { name: '원본 미리보기' }).click();
  const frame = page.frameLocator('.preview-dialog iframe');
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(9, 99, 88)');
  await expect(frame.locator('#attack')).toHaveCSS('padding-top', '17px');
  await expect(frame.locator('script,img,iframe,form,input,button,link,base')).toHaveCount(0);
  await expect(frame.locator('a')).not.toHaveAttribute('href');
  await expect(frame.locator('h1')).not.toHaveAttribute('onclick');
  await expect(page.locator('.preview-dialog iframe')).toHaveAttribute('sandbox', '');
  await expect(page.locator('.page-heading h1')).toHaveCSS('color', 'rgb(237, 237, 237)');
  const isolation = await frame.locator('body').evaluate(async () => {
    await document.fonts.ready;
    try { return parent.document.body.textContent; } catch (e) { return e.name; }
  });
  expect(isolation).toBe('SecurityError');
  const parentScriptExecuted = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.parentInlineScriptExecuted = true';
    document.head.append(script);
    return Boolean(window.parentInlineScriptExecuted);
  });
  expect(parentScriptExecuted).toBe(false);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  expect(attempts).toEqual([]);
  await page.getByRole('button', { name: '← 가져오기 확인으로' }).click();
  await page.getByRole('button', { name: '이 브라우저에 저장', exact: true }).click();
  const document = page.frameLocator('#meeting-content-frame');
  await expect(document.locator('h1')).toHaveCSS('color', 'rgb(9, 99, 88)');
  await expect(document.locator('script,img,iframe,form,link,base')).toHaveCount(0);
  await document.locator('body').evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  expect(attempts).toEqual([]);
});
