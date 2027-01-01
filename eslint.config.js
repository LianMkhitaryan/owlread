// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import svelte from 'eslint-plugin-svelte';
import tseslint from 'typescript-eslint';

// Unsafe HTML and hidden network calls, banned everywhere (architecture 10.1).
const unsafeSyntax = [
  {
    selector: 'AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]',
    message: 'Page content is untrusted: build DOM nodes instead of setting HTML (architecture 10.1).',
  },
  {
    selector: 'CallExpression[callee.property.name=/^(insertAdjacentHTML|createContextualFragment|setHTMLUnsafe|parseFromString)$/]',
    message: 'Page content is untrusted: build DOM nodes instead of parsing HTML (architecture 10.1).',
  },
  {
    selector: 'CallExpression[callee.object.name="document"][callee.property.name=/^(write|writeln)$/]',
    message: 'document.write is not allowed (architecture 10.1).',
  },
  {
    selector: 'CallExpression[callee.property.name="sendBeacon"]',
    message: 'No network requests of our own (architecture rule 2).',
  },
];

// Network APIs, banned outside the colour engine path (architecture rule 2 and 6.3).
const networkMessage = 'No network requests of our own (architecture rule 2). Only extension/lib/colour may fetch stylesheets.';
const networkGlobals = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts'].map((name) => ({
  name,
  message: networkMessage,
}));
const networkProperties = ['window', 'self', 'globalThis'].map((object) => ({
  object,
  property: 'fetch',
  message: networkMessage,
}));

// Browser and extension APIs, banned in the engine (architecture 3).
const browserGlobals = [
  'window',
  'document',
  'navigator',
  'location',
  'chrome',
  'browser',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'self',
].map((name) => ({
  name,
  message: 'The engine is pure TypeScript with no browser APIs (architecture 3).',
}));

export default defineConfig(
  { ignores: ['**/node_modules/', '**/.output/', '**/.wxt/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  // Svelte files, with TypeScript in their scripts; includes the ban on {@html} (10.1).
  svelte.configs.recommended,
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.svelte'] } },
    // TypeScript already checks names, and no-undef doesn't know browser globals here.
    rules: { 'no-undef': 'off' },
  },
  {
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-syntax': ['error', ...unsafeSyntax],
      'no-restricted-globals': ['error', ...networkGlobals],
      'no-restricted-properties': ['error', ...networkProperties],
    },
  },
  {
    files: ['packages/engine/**'],
    rules: {
      'no-restricted-globals': ['error', ...networkGlobals, ...browserGlobals],
    },
  },
  {
    // Firefox end-to-end tests and the speed check run in Node; chrome is used inside evaluate callbacks.
    files: ['extension/e2e/firefox/**', 'extension/e2e/perf/**'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        URL: 'readonly',
        WebSocket: 'readonly',
        chrome: 'readonly',
      },
    },
  },
  {
    // Only the harness drives the local Firefox over WebDriver BiDi, which needs WebSocket; every
    // other network global stays banned there too (architecture 11).
    files: ['extension/e2e/firefox/firefox.mjs'],
    rules: {
      'no-restricted-globals': ['error', ...networkGlobals.filter((global) => global.name !== 'WebSocket')],
    },
  },
  {
    // Reads only the extension's own font files, in the background (6.2): fetch allowed, nothing else.
    files: ['extension/lib/font-store.ts'],
    rules: {
      'no-restricted-globals': ['error', ...networkGlobals.filter((global) => global.name !== 'fetch')],
    },
  },
  {
    files: ['extension/lib/colour/**'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
    },
  },
);
