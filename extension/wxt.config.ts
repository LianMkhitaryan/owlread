import { TEXT_CSS } from '@owlread/engine';
import { defineConfig } from 'wxt';

const TEXT_CSS_ID = 'virtual:owlread-text.css';

export default defineConfig({
  // Svelte for the popup and other extension pages (architecture 3).
  modules: ['@wxt-dev/module-svelte'],
  // MV3 for every browser, Firefox included (architecture 3).
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    // From public/_locales (architecture 13).
    name: '__MSG_extensionName__',
    description: '__MSG_extensionDescription__',
    default_locale: 'en',
    // Permissions are added step by step, only when a feature needs them (architecture 10).
    // storage: settings, profiles and per-site overrides, on the device only (5).
    permissions: ['storage'],
    // All sites: the text stage runs on every page, and the popup reads the current tab's address to
    // show its per-site switch (10). Firefox lets users withhold this; the popup then says it can't
    // reach the site.
    host_permissions: ['<all_urls>'],
    // The text stage (entrypoints/text.ts) on every page and frame, before the page draws (7).
    // Paths are where WXT writes the unlisted script and its stylesheet.
    content_scripts: [
      {
        matches: ['<all_urls>'],
        js: ['text.js'],
        css: ['assets/text.css'],
        run_at: 'document_start',
        all_frames: true,
        match_about_blank: true,
      },
    ],
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          // TODO: add a permanent `id` before the first Firefox Add-ons publish.
          // Owlread collects no data (architecture 2 and 10).
          data_collection_permissions: { required: ['none'] },
        },
      },
    }),
  }),
  hooks: {
    // The manifest lists the text stage's files by hand: fail the build if WXT ever writes them elsewhere.
    'build:done': (_wxt, output) => {
      const written = new Set(output.steps.flatMap((step) => step.chunks.map((chunk) => chunk.fileName)));
      const missing = (output.manifest.content_scripts ?? [])
        .flatMap((script) => [...(script.js ?? []), ...(script.css ?? [])])
        .filter((file) => !written.has(file));
      if (missing.length > 0) throw new Error(`Manifest lists files the build did not write: ${missing.join(', ')}`);
    },
  },
  vite: () => ({
    plugins: [
      {
        // The engine's text stylesheet as a CSS file listed in the manifest: the browser applies it
        // before any script runs, and pages can't see it in document.styleSheets.
        // Read once when the config loads: restart `wxt dev` after changing the engine's stylesheet.
        name: 'owlread-text-css',
        resolveId: (id) => (id === TEXT_CSS_ID ? TEXT_CSS_ID : undefined),
        load: (id) => (id === TEXT_CSS_ID ? TEXT_CSS : undefined),
      },
    ],
  }),
});
