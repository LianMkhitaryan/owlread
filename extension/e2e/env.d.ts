// Names the end-to-end tests use outside the extension's own code.
// chrome: inside evaluate callbacks, which run in the extension's pages and service worker.
declare const chrome: typeof import('wxt/browser').browser;
// process: Playwright's config runs in Node; only CI is read.
declare const process: { env: Record<string, string | undefined> };
