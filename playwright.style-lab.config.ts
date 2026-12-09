import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:57407';

export default defineConfig({
  testDir: './tests/style-lab',
  outputDir: './output/playwright/style-lab',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    channel: 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop-1440',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'desktop-1280',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: {
    command: 'pnpm --filter @pm-copilot/workbench-style-lab dev --port 57407',
    url: baseURL,
    reuseExistingServer: false,
  },
});
