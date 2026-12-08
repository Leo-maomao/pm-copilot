import { defineConfig, devices } from '@playwright/test';

const port = process.env.PM_COPILOT_WORKBENCH_E2E_PORT ?? '57404';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/workbench',
  outputDir: './test-results/workbench',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    ...devices['Desktop Chrome'],
    browserName: 'chromium',
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node tests/workbench/start-server.mjs',
    url: baseURL,
    reuseExistingServer: false,
  },
});
