import { test, expect } from '@playwright/test';

async function ready(page) {
  await page.clock.install({ time: new Date('2026-12-26T12:00:00+08:00') });
  await page.goto('./?demo=1');
  await expect(page.locator('#app-toast')).toContainText('이 브라우저에 저장됨');
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('mymeetbook.demo.v1'));
    const sample = { ...data.meetings[0], summary: '', actions: [], questions: [], decisions: [], project: '', searchText: '' };
    data.meetings = [
      { ...sample, id: 'a1', customer: '가상 고객 A', date: '2026-12-15', title: '가상 UART 첫 회의', searchText: 'UART' },
      { ...sample, id: 'a2', customer: '가상 고객 A', date: '2026-12-15', title: '가상 UART 후속 회의', searchText: 'UART' },
      { ...sample, id: 'b1', customer: '가상 고객 B', date: '2026-12-16', title: '가상 B 회의' },
      { ...sample, id: 'j1', customer: '가상 고객 B', date: '2027-01-04', title: '가상 새해 회의' },
      { ...sample, id: 'previous', customer: '가상 고객 A', date: '2026-11-30', title: '가상 지난달 회의' },
      { ...sample, id: 'unknown', customer: '가상 고객 C', date: '', title: '날짜 미지정 가상 회의' }
    ];
    data.originals.a1 = '<h1>가상 UART 첫 회의</h1>';
    data.originals.a2 = '<h1>가상 UART 후속 회의</h1>';
    localStorage.setItem('mymeetbook.demo.v1', JSON.stringify(data));
  });
  await page.reload();
  await expect(page.locator('.meeting-card')).toHaveCount(6);
}

test('compact calendar marks only meeting dates and filters the chosen day', async ({ page }, testInfo) => {
  await ready(page);
  await expect(page.locator('#customer-filter option')).toHaveText(['모든 고객', '가상 고객 B', '가상 고객 A', '가상 고객 C']);
  await expect(page.locator('.calendar-month h2')).toHaveText(['2026년 11월', '2026년 12월']);
  await expect(page.locator('.calendar-day.has-meetings')).toHaveCount(3);
  await expect(page.locator('[data-calendar-date="2026-12-14"]')).toBeDisabled();
  const months = await page.locator('.calendar-month').evaluateAll(nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; }));
  expect(months[0].y).toBe(months[1].y);
  expect(months[1].x).toBeGreaterThan(months[0].x + months[0].width);
  await page.getByRole('button', { name: '2026-11-30 미팅 1건', exact: true }).click();
  await expect(page.locator('.meeting-card')).toHaveCount(1);
  await expect(page.locator('.meeting-card')).toContainText('가상 지난달 회의');
  await page.getByRole('button', { name: '2026-12-15 미팅 2건', exact: true }).click();
  await expect(page.locator('.meeting-card')).toHaveCount(2);
  await expect(page.locator('[data-calendar-date="2026-12-15"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await page.locator('.meeting-calendar').boundingBox()).height).toBeLessThanOrEqual(235);
  const calendarBounds = await page.locator('.meeting-calendar').boundingBox();
  const listBounds = await page.locator('.meeting-list').boundingBox();
  expect(calendarBounds.x).toBeCloseTo(listBounds.x, 0);
  expect(calendarBounds.width).toBeCloseTo(listBounds.width, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `test-results/${testInfo.project.name}-calendar.png`, fullPage: true });
  await page.getByRole('button', { name: '전체 날짜 보기' }).click();
  await expect(page.locator('.meeting-card')).toHaveCount(6);
  await page.getByRole('button', { name: '다음 달', exact: true }).click();
  await expect(page.locator('.calendar-month h2')).toHaveText(['2026년 12월', '2027년 1월']);
  await page.getByRole('button', { name: '2027-01-04 미팅 1건', exact: true }).click();
  await expect(page.locator('.meeting-card')).toHaveCount(1);
  await expect(page.locator('.meeting-card')).toContainText('가상 새해 회의');
  await page.getByRole('button', { name: '이전 달', exact: true }).click();
  await expect(page.locator('.meeting-card')).toHaveCount(6);
});

test('calendar combines with customer/search and survives reading and system Back', async ({ page }) => {
  await ready(page);
  await page.locator('#customer-filter').selectOption('가상 고객 A');
  await page.locator('#search-input').fill('UART');
  await expect(page.locator('[data-calendar-date="2026-12-16"]')).toBeDisabled();
  await page.getByRole('button', { name: '2026-12-15 미팅 2건', exact: true }).click();
  await page.locator('[data-meeting="a1"]').click();
  await expect(page.frameLocator('#meeting-content-frame').locator('h1')).toHaveText('가상 UART 첫 회의');
  await page.goBack();
  await expect(page.locator('[data-calendar-date="2026-12-15"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.calendar-month h2')).toHaveText(['2026년 11월', '2026년 12월']);
  await expect(page.locator('#search-input')).toHaveValue('UART');
  await expect(page.locator('#customer-filter')).toHaveValue('가상 고객 A');
  await expect(page.locator('.meeting-card')).toHaveCount(2);
  await page.locator('#search-input').fill('없는 단어');
  await expect(page.getByRole('heading', { name: '검색 결과가 없습니다' })).toBeVisible();
  await page.getByRole('button', { name: '검색 및 필터 초기화' }).click();
  await expect(page.locator('.meeting-card')).toHaveCount(6);
});

test('search moves a distant calendar to the latest matching dated meeting', async ({ page }) => {
  await ready(page);
  for (let i = 0; i < 13; i++) await page.getByRole('button', { name: '다음 달', exact: true }).click();
  await expect(page.locator('.calendar-month h2')).toHaveText(['2027년 12월', '2028년 1월']);
  await page.locator('#search-input').fill('UART');
  await expect(page.locator('.calendar-month h2')).toHaveText(['2026년 11월', '2026년 12월']);
  await expect(page.locator('.meeting-card')).toHaveCount(2);
  await page.getByRole('button', { name: '2026-12-15 미팅 2건', exact: true }).click();
  await page.locator('#search-input').fill('새해');
  await expect(page.locator('.calendar-month h2')).toHaveText(['2026년 12월', '2027년 1월']);
  await expect(page.locator('.calendar-day.chosen')).toHaveCount(0);
  await expect(page.locator('.meeting-card')).toHaveCount(1);
  await expect(page.locator('.meeting-card')).toContainText('가상 새해 회의');
  await page.locator('#search-input').fill('날짜 미지정');
  await expect(page.locator('.meeting-card')).toHaveCount(1);
  await expect(page.locator('.calendar-month h2')).toHaveText(['2026년 12월', '2027년 1월']);
  await page.locator('#search-input').fill('결과 없는 단어');
  await expect(page.locator('.meeting-card')).toHaveCount(0);
  await expect(page.locator('.calendar-month h2')).toHaveText(['2026년 12월', '2027년 1월']);
});
