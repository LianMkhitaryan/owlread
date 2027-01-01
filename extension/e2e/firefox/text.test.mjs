// The text stage in Firefox (architecture 6.2, 7, 11): the core checks of the Chromium suite.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startFirefox, storedData, waitFor } from './firefox.mjs';

const page = (body, head = '') => `<!doctype html><html lang="en"><head><title>Test</title>${head}</head><body>${body}</body></html>`;
const paragraphs = (count) =>
  Array.from({ length: count }, (_, index) => `<p id="p${index}">Paragraph ${index}. ${'The quick brown fox jumps over the lazy dog. '.repeat(6)}</p>`).join('\n');
const COMPONENT = `<script>customElements.define('x-article', class extends HTMLElement {
  constructor() { super(); const p = document.createElement('p'); p.className = 'inner'; p.textContent = 'Shadow text.'; this.attachShadow({ mode: 'open' }).append(p); }
});</script>`;

const PAGES = {
  '/article': page('<p id="text">Reading test.</p><iframe id="blank" src="about:blank"></iframe>'),
  '/long': page(`<div style="max-width: 40em; margin: auto">${paragraphs(80)}</div>`),
  '/components': page('<p id="text">Light text.</p><x-article id="host"></x-article>', COMPONENT),
};

const zoom = (selector) => `getComputedStyle(document.querySelector('${selector}')).zoom`;
const trace = `({ attribute: document.documentElement.getAttribute('data-owlread'), values: document.querySelectorAll('style[data-owlread-values]').length })`;

let firefox;
before(async () => {
  firefox = await startFirefox(PAGES);
});
after(async () => {
  await firefox?.close();
});

// A per-test limit, so a stuck test fails instead of running until the CI job's timeout.
describe('text stage in Firefox', { timeout: 60_000 }, () => {
  test('applies the profile text size and follows changes live', async () => {
    await firefox.setData(storedData(150));
    const tab = await firefox.newTab();
    await tab.goto('/article');
    await waitFor(() => tab.evaluate(zoom('#text')), '1.5');
    await firefox.setData(storedData(200));
    await waitFor(() => tab.evaluate(zoom('#text')), '2');
    await tab.close();
  });

  test('leaves no trace on a site that is switched off, then applies when it is on again', async () => {
    await firefox.setData(storedData(150, [{ host: '127.0.0.1', enabled: false }]));
    const tab = await firefox.newTab();
    await tab.goto('/article');
    // The content script sends no signal when it decides to do nothing, so the 300 ms wait is a
    // heuristic; turning Owlread on at the end shows it was running on this page.
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(await tab.evaluate(trace), { attribute: null, values: 0 });
    assert.equal(await tab.evaluate(zoom('#text')), '1');
    assert.equal(await tab.evaluate(`document.getElementById('blank').contentDocument.documentElement.getAttribute('data-owlread')`), null);
    await firefox.setData(storedData(200));
    await waitFor(() => tab.evaluate(zoom('#text')), '2');
    await tab.close();
  });

  test('styles an about:blank frame like its page', async () => {
    await firefox.setData(storedData(150));
    const tab = await firefox.newTab();
    await tab.goto('/article');
    await tab.evaluate(`document.getElementById('blank').contentDocument.body.append(Object.assign(document.createElement('p'), { textContent: 'Frame text' }))`);
    await waitFor(() => tab.evaluate(`getComputedStyle(document.getElementById('blank').contentDocument.querySelector('p')).zoom`), '1.5');
    await tab.close();
  });

  test('the page watcher puts the root attribute back', async () => {
    await firefox.setData(storedData(150));
    const tab = await firefox.newTab();
    await tab.goto('/article');
    await waitFor(() => tab.evaluate(zoom('#text')), '1.5');
    await tab.evaluate(`document.documentElement.removeAttribute('data-owlread')`);
    await waitFor(() => tab.evaluate(trace), { attribute: 'size', values: 1 });
    await tab.close();
  });

  test("keeps the reader's place when the size changes", async () => {
    await firefox.setData(storedData(100));
    const tab = await firefox.newTab();
    await tab.goto('/long');
    await tab.evaluate(`window.scrollTo(0, document.getElementById('p40').getBoundingClientRect().top + window.scrollY - window.innerHeight / 3)`);
    const top = `Math.round(document.getElementById('p40').getBoundingClientRect().top)`;
    const before = await tab.evaluate(top);
    await firefox.setData(storedData(150));
    await waitFor(() => tab.evaluate(zoom('#p40')), '1.5');
    assert.ok(Math.abs((await tab.evaluate(top)) - before) <= 8, 'paragraph 40 stays within 8 px');
    await tab.close();
  });

  test('adds the bundled Atkinson Hyperlegible without showing the page an extension address', async () => {
    const data = storedData(100);
    Object.assign(data.profiles[0].settings.text, { font: 'atkinson' });
    await firefox.setData(data);
    const tab = await firefox.newTab();
    await tab.goto('/article');
    // The four faces Owlread adds (regular and bold, Latin and Latin-extended), loaded.
    const faces = `[...document.fonts].filter((face) => face.family === 'Atkinson Hyperlegible' && face.status === 'loaded').length`;
    await waitFor(() => tab.evaluate(faces), 4);
    assert.equal(await tab.evaluate(`performance.getEntries().filter((entry) => entry.name.includes('extension://')).length`), 0);
    assert.equal(await tab.evaluate(`document.documentElement.outerHTML.includes('extension://')`), false);
    Object.assign(data.profiles[0].settings.text, { font: 'verdana' });
    await firefox.setData(data);
    await waitFor(() => tab.evaluate(faces), 0);
    await tab.close();
  });

  test('styles text inside open shadow roots and removes the sheet when turned off', async () => {
    await firefox.setData(storedData(150));
    const tab = await firefox.newTab();
    await tab.goto('/components');
    const inner = `getComputedStyle(document.getElementById('host').shadowRoot.querySelector('.inner')).zoom`;
    await waitFor(() => tab.evaluate(inner), '1.5');
    await firefox.setData(storedData(150, [{ host: '127.0.0.1', enabled: false }]));
    await waitFor(() => tab.evaluate(inner), '1');
    assert.equal(await tab.evaluate(`document.getElementById('host').shadowRoot.adoptedStyleSheets.length`), 0);
    await tab.close();
  });
});
