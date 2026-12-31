// End-to-end tests in Chromium with the built extension (architecture 11). Run `pnpm build` first.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  // Only Playwright's own tests; the Firefox tests in e2e/firefox use Node's test runner.
  testMatch: '**/*.spec.ts',
  // Each test starts its own browser with the extension; one at a time keeps CI steady.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  timeout: 30_000,
});
