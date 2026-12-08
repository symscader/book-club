const { defineConfig } = require('@playwright/test');

const url = process.env.BOOK_CLUB_URL;
if (!url || !/^https:\/\//i.test(url)) {
  throw new Error('Укажи BOOK_CLUB_URL — полный адрес сайта, начинающийся с https://');
}

module.exports = defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: { timeout: 12_000 },
  retries: 1,
  workers: 1,
  use: {
    baseURL: url.replace(/\/+$/, '') + '/',
    browserName: 'chromium',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 900 }
  },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
});
