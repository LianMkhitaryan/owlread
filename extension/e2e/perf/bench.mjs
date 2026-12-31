// Speed check (architecture 11): Owlread's own script time per page load in Chromium, on a reference
// article page and an iframe-heavy page, median of 5 runs. Blocking time and idle-time work (shadow-root
// scans, 7) are measured apart from a CPU profile.
//
//   node e2e/perf/bench.mjs                    one build: checks the 5 ms budget per document
//   node e2e/perf/bench.mjs --base <output>    also compares with another build: fails on a slowdown
//
// <output> is a WXT output folder holding chrome-mv3 (for example a build of the base branch).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HEAD = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const RUNS = 5;
// Text stage budget, in ms of blocking script time per document: the page and each frame (11).
const BUDGET = 5;
// A slowdown fails only past 20% and at least this many ms per document: CPU profiles sample every
// 50 µs, and the same build measured against itself varied by up to 17%, about 0.45 ms.
const SLOWDOWN = 0.2;
const NOISE_FLOOR = 0.5;
// Time after the load event that is still counted, so idle-time work is included.
const AFTER_LOAD = 1_500;

const paragraphs = (count) =>
  Array.from({ length: count }, (_, index) => `<p>Paragraph ${index}. ${'The quick brown fox jumps over the lazy dog. '.repeat(8)}</p>`).join('\n');
const navigation = Array.from({ length: 60 }, (_, index) => `<li><a href="#s${index}">Section ${index}</a></li>`).join('');
const table = `<table>${Array.from({ length: 40 }, (_, row) => `<tr>${Array.from({ length: 6 }, (_, cell) => `<td>${row}.${cell}</td>`).join('')}</tr>`).join('')}</table>`;
// About 3,000 elements: navigation, headings, running text, lists, a table and figures.
const ARTICLE = `<!doctype html><html lang="en"><head><title>Reference article</title></head><body>
<header><nav><ul>${navigation}</ul></nav></header>
<main><article>${Array.from({ length: 12 }, (_, index) => `<h2 id="s${index}">Section ${index}</h2>${paragraphs(10)}<ul>${'<li>A list item with <a href="#">a link</a> and <em>emphasis</em>.</li>'.repeat(8)}</ul><figure><div style="height: 120px; background: #ddd"></div><figcaption>Figure ${index}.</figcaption></figure>`).join('')}${table}</article></main>
<footer>${paragraphs(2)}</footer></body></html>`;
const FRAME = `<!doctype html><html lang="en"><head><title>Frame</title></head><body>${paragraphs(4)}</body></html>`;
// 30 same-site iframes, as embeds, ads and widgets would be.
const FRAMES = `<!doctype html><html lang="en"><head><title>Many frames</title></head><body>${paragraphs(10)}
${Array.from({ length: 30 }, (_, index) => `<iframe src="/frame/${index}" width="300" height="150"></iframe>`).join('\n')}</body></html>`;
const PAGES = { 'https://article.bench/': ARTICLE, 'https://frames.bench/': FRAMES };
// Documents that run Owlread on each page: the page itself, plus its frames.
const DOCUMENTS = { 'https://article.bench/': 1, 'https://frames.bench/': 31 };

/** Column of the idle worker in the built content script: the function passed to requestIdleCallback. */
function idleWorkerColumns(build) {
  const lines = fs.readFileSync(path.join(build, 'text.js'), 'utf8').split('\n');
  const columns = new Set();
  lines.forEach((line, lineNumber) => {
    for (const call of line.matchAll(/requestIdleCallback\((\w+)\s*,/g)) {
      const name = call[1].replace(/[$]/g, '\\$');
      for (const definition of line.matchAll(new RegExp(`[,;{(\\s]${name}=`, 'g'))) {
        // The profiler reports an arrow function at the start of its parameters, just after the '='.
        const at = definition.index + definition[0].length;
        for (let delta = 0; delta <= 2; delta++) columns.add(`${lineNumber}:${at + delta}`);
      }
    }
  });
  if (columns.size === 0) throw new Error('Could not find the idle worker in text.js; update idleWorkerColumns');
  return columns;
}

/** Owlread's script time on one page load: total and idle-time part, in ms. */
async function measure(context, url, idleColumns) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 50 });
  await cdp.send('Profiler.start');
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(AFTER_LOAD);
  const { profile } = await cdp.send('Profiler.stop');
  await page.close();

  const parent = new Map();
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const ours = (node) => node.callFrame.url.startsWith('chrome-extension://') && node.callFrame.url.endsWith('/text.js');
  const self = new Map();
  profile.samples.forEach((id, index) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[index + 1] ?? 0)));

  let total = 0;
  let idle = 0;
  for (const [id, micros] of self) {
    const node = nodes.get(id);
    if (!ours(node)) continue;
    total += micros;
    // The outermost Owlread frame tells who started the work: the idle worker, or anything else.
    let outer = node;
    for (let above = parent.get(id); above !== undefined; above = parent.get(above)) if (ours(nodes.get(above))) outer = nodes.get(above);
    if (idleColumns.has(`${outer.callFrame.lineNumber}:${outer.callFrame.columnNumber}`)) idle += micros;
  }
  return { total: total / 1000, idle: idle / 1000 };
}

async function openBrowser(build) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${build}`, `--load-extension=${build}`],
  });
  for (const [url, body] of Object.entries(PAGES)) await context.route(url, (route) => route.fulfill({ contentType: 'text/html', body }));
  await context.route('https://frames.bench/frame/*', (route) => route.fulfill({ contentType: 'text/html', body: FRAME }));
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  // Text size 150% everywhere, so every stage that runs on a normal page runs here.
  const meta = (id) => ({ id, updatedAt: 1000, deviceId: 'device-bench' });
  const data = {
    schemaVersion: 1,
    activeProfileId: 'profile-bench',
    consents: { sync: false },
    sites: [],
    profiles: [{ ...meta('profile-bench'), name: 'Bench', preset: null, settings: { text: { sizePercent: 150 } } }],
  };
  await worker.evaluate((value) => chrome.storage.local.set({ data: value }), data);
  return context;
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const ms = (value) => `${value.toFixed(2)} ms`;

async function main() {
  const baseIndex = process.argv.indexOf('--base');
  const base = baseIndex === -1 ? undefined : path.resolve(process.argv[baseIndex + 1], 'chrome-mv3');
  const builds = { head: HEAD, ...(base ? { base } : {}) };
  // Both builds open side by side, measured turn about, so a busy moment on the machine hits both.
  const opened = {};
  for (const [name, build] of Object.entries(builds)) opened[name] = { context: await openBrowser(build), columns: idleWorkerColumns(build) };
  const runs = {};
  for (const name of Object.keys(builds)) runs[name] = Object.fromEntries(Object.keys(PAGES).map((url) => [url, []]));
  for (const url of Object.keys(PAGES)) {
    // One warm-up load per build, not counted.
    for (const { context, columns } of Object.values(opened)) await measure(context, url, columns);
    for (let run = 0; run < RUNS; run++) {
      for (const [name, { context, columns }] of Object.entries(opened)) runs[name][url].push(await measure(context, url, columns));
    }
  }
  for (const { context } of Object.values(opened)) await context.close();
  const results = {};
  for (const [name, pages] of Object.entries(runs)) {
    results[name] = {};
    for (const [url, list] of Object.entries(pages)) {
      results[name][url] = { blocking: median(list.map((run) => run.total - run.idle)), idle: median(list.map((run) => run.idle)) };
    }
  }

  const failures = [];
  console.log(`Owlread script time per page load, Chromium, median of ${RUNS} runs:`);
  for (const url of Object.keys(PAGES)) {
    const head = results.head[url];
    const perDocument = DOCUMENTS[url] > 1 ? ` (${ms(head.blocking / DOCUMENTS[url])} per document)` : '';
    let line = `  ${url.padEnd(24)} blocking ${ms(head.blocking)}${perDocument}, idle ${ms(head.idle)}`;
    if (results.base) {
      const was = results.base[url];
      const change = was.blocking > 0 ? (head.blocking - was.blocking) / was.blocking : 0;
      line += ` (base: blocking ${ms(was.blocking)}, idle ${ms(was.idle)}; ${change >= 0 ? '+' : ''}${(change * 100).toFixed(0)}%)`;
      if (change > SLOWDOWN && head.blocking - was.blocking >= NOISE_FLOOR * DOCUMENTS[url]) {
        failures.push(`${url}: blocking time ${ms(was.blocking)} → ${ms(head.blocking)}, more than ${SLOWDOWN * 100}% slower`);
      }
    }
    console.log(line);
  }
  // The budget is in ms, so it depends on the machine: CI runners were measured about 1.7 times slower
  // than a developer laptop. There it is a warning; the slowdown check, on one runner, is what fails.
  for (const url of Object.keys(PAGES)) {
    const perDocument = results.head[url].blocking / DOCUMENTS[url];
    if (perDocument <= BUDGET) continue;
    const message = `${url}: blocking time ${ms(perDocument)} per document is over the ${BUDGET} ms budget`;
    if (process.env.CI) console.log(`::warning::${message} (on a CI runner)`);
    else failures.push(message);
  }

  if (failures.length > 0) {
    console.error(`Speed check failed:\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else console.log('Speed check passed.');
}

await main();
