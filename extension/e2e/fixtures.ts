// A Chromium browser with the built extension, local test sites and helpers for stored data.
// Test pages are served by the browser itself (page.route), so tests never reach the network.
import { chromium, test as base, type BrowserContext, type Frame, type Page, type Worker } from '@playwright/test';

// Decoded, so a checkout path with spaces still works.
const EXTENSION = decodeURIComponent(new URL('../.output/chrome-mv3', import.meta.url).pathname);

/** A page with running text, an about:blank frame and a sandboxed frame. */
export const ARTICLE = `<!doctype html><html lang="en"><head><title>Article</title></head><body>
<h1>Reading test</h1><p id="text">The quick brown fox jumps over the lazy dog.</p>
<iframe id="blank" src="about:blank"></iframe>
<script>document.getElementById('blank').contentDocument.body.innerHTML = '<p>Frame text</p>';</script>
</body></html>`;

interface Fixtures {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  /** Replaces Owlread's stored data; undefined removes it. */
  setData: (data: unknown) => Promise<void>;
  /**
   * Opens the popup as a page, as if the active tab showed url (null: an address Owlread can't see).
   * allSites: whether Owlread has access to every site; grant: the answer to an access request.
   * Calls to permissions.contains and request, tabs.reload and window.close are recorded in window.calls.
   */
  openPopup: (url: string | null, options?: { incognito?: boolean; allSites?: boolean; grant?: boolean }) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    for (const host of ['site.test', 'news.site.test', 'other.test']) {
      await context.route(`https://${host}/**`, (route) => route.fulfill({ contentType: 'text/html', body: ARTICLE }));
    }
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')));
  },
  extensionId: async ({ worker }, use) => {
    await use(new URL(worker.url()).host);
  },
  setData: async ({ worker }, use) => {
    await use(async (data) => {
      await worker.evaluate(
        (value) => (value === undefined ? chrome.storage.local.remove('data') : chrome.storage.local.set({ data: value })),
        data,
      );
    });
  },
  openPopup: async ({ context, extensionId }, use) => {
    await use(async (url, options = {}) => {
      const page = await context.newPage();
      // Opened as a tab, the popup would see itself as the active tab, so the tab lookup is stubbed,
      // and so are the permission prompt and the tab reload, which tests can't answer or see.
      await page.addInitScript(
        ([tabUrl, incognito, allSites, grant]) => {
          const calls: unknown[][] = [];
          (window as unknown as { calls: unknown[][] }).calls = calls;
          const tab = { id: 7, incognito, ...(tabUrl === null ? {} : { url: tabUrl }) };
          chrome.tabs.query = (async () => [tab]) as unknown as typeof chrome.tabs.query;
          chrome.tabs.reload = (async (id: number) => void calls.push(['reload', id])) as unknown as typeof chrome.tabs.reload;
          chrome.permissions.contains = (async (query: unknown) => {
            calls.push(['contains', query]);
            return allSites;
          }) as unknown as typeof chrome.permissions.contains;
          chrome.permissions.request = (async (request: unknown) => {
            calls.push(['request', request]);
            return grant;
          }) as unknown as typeof chrome.permissions.request;
          window.close = () => void calls.push(['close']);
        },
        [url, options.incognito ?? false, options.allSites ?? true, options.grant ?? true] as const,
      );
      await page.goto(`chrome-extension://${extensionId}/popup.html`);
      await page.getByRole('heading', { level: 2 }).first().waitFor();
      return page;
    });
  },
});

export const expect = test.expect;

const meta = (id: string) => ({ id, updatedAt: 1000, deviceId: 'device-e2e' });

/** Stored data with one active profile and the given per-site overrides. */
export function storedData(sizePercent: number, sites: { host: string; wholeDomain?: boolean; enabled: boolean }[] = []) {
  return {
    schemaVersion: 1,
    activeProfileId: 'profile-e2e',
    consents: { sync: false },
    profiles: [{ ...meta('profile-e2e'), name: 'Test', preset: null, settings: { text: { sizePercent } } }],
    sites: sites.map((site, index) => ({
      ...meta(`site-e2e-${index}`),
      host: site.host,
      wholeDomain: site.wholeDomain ?? false,
      settings: { enabled: site.enabled },
    })),
  };
}

/** Computed zoom of the test paragraph, or of the first paragraph in a frame. */
export const textZoom = (page: Page | Frame) =>
  page.locator('#text, body > p').first().evaluate((element) => getComputedStyle(element).zoom);

/** Everything Owlread could leave on a page: the root attribute and its values element. */
export const owlreadTrace = (page: Page | Frame) =>
  page.evaluate(() => ({
    attribute: document.documentElement.getAttribute('data-owlread'),
    values: document.querySelectorAll('style[data-owlread-values]').length,
  }));
