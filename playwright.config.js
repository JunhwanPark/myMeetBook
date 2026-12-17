import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:5173/myMeetBook/', headless: true, channel: 'msedge', trace: 'retain-on-failure' },
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5173/myMeetBook/', reuseExistingServer: !process.env.CI },
  projects: [{ name: 'mobile', use: { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true } }, { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } }]
});
