import { defineConfig, devices } from '@playwright/test';

/**
 * Tests in a real browser (tests/e2e): the menus, the layout and the 3D view
 * against the production build (`vite preview`). The unit tests use happy-dom,
 * which has no layout and no WebGL. `npm run test:e2e`.
 */
const PORT = 4173;
/** The shared world's server for the tests: its own port, and room for all the pages that run at once. */
export const SERVER_PORT = 18801;
/** The shared screen's own world (tests/e2e/sharedScreen.spec.ts): no other test's boats, and the usual limits. */
export const SCREEN_SERVER_PORT = 18802;
/** The vote's own world (tests/e2e/shared.spec.ts): every boat there has a vote, so no other test's may be in it. */
export const VOTE_SERVER_PORT = 18803;

export default defineConfig({
  testDir: 'tests/e2e',
  // The 3D view is drawn in software (SwiftShader) at ~10 frames per second, and
  // every page takes a whole CPU core or more: few workers, long time limits.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    // The tests read the Swedish texts; the page is English for a browser not set to Swedish (src/i18n).
    locale: 'sv-SE',
    baseURL: `http://localhost:${PORT}/ubatssim/`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/ubatssim/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npx tsx server/main.ts',
      url: `http://127.0.0.1:${SERVER_PORT}/ubatssim/halsa`,
      reuseExistingServer: false,
      env: {
        UBATSSIM_PORT: String(SERVER_PORT),
        UBATSSIM_ORIGINS: `http://localhost:${PORT}`,
        UBATSSIM_SEA: 'calm',
        UBATSSIM_MAX_PLAYERS: '40',
        UBATSSIM_BOATS_PER_IP: '40',
        UBATSSIM_RECONNECT_S: '2',
      },
    },
    {
      command: 'npx tsx server/main.ts',
      url: `http://127.0.0.1:${SCREEN_SERVER_PORT}/ubatssim/halsa`,
      reuseExistingServer: false,
      env: {
        UBATSSIM_PORT: String(SCREEN_SERVER_PORT),
        UBATSSIM_ORIGINS: `http://localhost:${PORT}`,
        UBATSSIM_SEA: 'calm',
        UBATSSIM_RECONNECT_S: '2',
      },
    },
    {
      command: 'npx tsx server/main.ts',
      url: `http://127.0.0.1:${VOTE_SERVER_PORT}/ubatssim/halsa`,
      reuseExistingServer: false,
      env: {
        UBATSSIM_PORT: String(VOTE_SERVER_PORT),
        UBATSSIM_ORIGINS: `http://localhost:${PORT}`,
        UBATSSIM_SEA: 'calm',
        UBATSSIM_RECONNECT_S: '2',
      },
    },
  ],
});
