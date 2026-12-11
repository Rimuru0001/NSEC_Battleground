import { defineConfig } from '@playwright/test';

const url = 'http://127.0.0.1:4174';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: url, trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4174 --strictPort',
    url,
    reuseExistingServer: !process.env.CI
  }
});
