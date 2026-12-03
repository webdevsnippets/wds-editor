import { defineConfig, devices } from '@playwright/test';

// Browser tests against the dev demo (index.html) with the Node file API from examples/node.
//   npm run e2e       -> installed Microsoft Edge, desktop + phone size (no browser download needed)
//   npm run e2e:all   -> also Chromium, Firefox and WebKit; run "npx playwright install" once first
const PORT = 5199;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure'
  },
  projects: [
    { name: 'edge', grepInvert: /@mobile/, use: { ...devices['Desktop Edge'], channel: 'msedge' } },
    { name: 'mobile', grep: /@mobile/, use: { ...devices['Pixel 7'], channel: 'msedge' } },
    { name: 'chromium', grepInvert: /@mobile/, use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', grepInvert: /@mobile/, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', grepInvert: /@mobile/, use: { ...devices['Desktop Safari'] } }
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    env: { WDS_DEV_UPLOADS: '.e2e-uploads' },
    reuseExistingServer: false
  }
});
