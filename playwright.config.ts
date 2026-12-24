import { defineConfig, devices } from '@playwright/test';

// Needs a Convex backend: `pnpm convex:local` in another shell.
// LIVE_URL=<site> runs the same suite against a deployed site instead.
// It finishes a live-mode session, so unset the PHOTON_* settings on that
// deployment first or the fictional note is sent to the real parent space.
const live = process.env.LIVE_URL;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  use: { baseURL: live ?? 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  webServer: live
    ? undefined
    : {
        command: 'pnpm dev --port 4173 --strictPort',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
      },
  projects: [
    {
      name: 'desktop-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'phone-chromium',
      use: { ...devices['Pixel 5'], viewport: { width: 320, height: 568 } },
    },
    {
      name: 'phone-webkit',
      use: { ...devices['iPhone SE'], viewport: { width: 320, height: 568 } },
    },
  ],
});
