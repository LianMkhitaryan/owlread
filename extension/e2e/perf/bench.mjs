// Speed check (architecture 11): Owlread's own script time per page load in Chromium, on a reference
// article page and an iframe-heavy page, median of 9 runs. The browser's own style and layout work is
// not measured yet. Blocking time and idle-time work (shadow-root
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
// Measured turn about, the two builds swapping who goes first each run.
const RUNS = 9;
// Text stage budget, in ms of blocking script time per document, averaged over the page and its frames (11).
const BUDGET = 5;
// The same budget for CI runners, measured about 1.7 times slower than a developer laptop: a hard
// limit there, so small slowdowns can't add up past the budget while each PR passes on its own.
const CI_BUDGET = 8;
// A slowdown fails past 20% and at least 1 ms of total time on the page: the same build measured
// against itself varied by up to 25% (0.93 ms). Blocking time alone fails past 20% and 2 ms, as how
// work splits between blocking and idle moved by up to 1.2 ms between runs.
const SLOWDOWN = 0.2;
const NOISE_FLOOR = 1;
const BLOCKING_NOISE_FLOOR = 2;
// Time after the load event that is still counted: the first shadow-root scan and its idle work
// are included, the later scans at 2 s and 10 s (7) are not.
const AFTER_LOAD = 1_500;
// Name of the idle worker in the content script (extension/lib/shadow.ts); other idle-time work is
// named with the same start (owlreadIdleFont in extension/lib/fonts.ts).
const IDLE_WORKER = 'owlreadIdleWork';
const IDLE_PREFIX = 'owlreadIdle';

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
// The same pages again with the bundled font chosen for those sites, as three of the looks choose it.
const PAGES = {
  'https://article.bench/': ARTICLE,
  'https://frames.bench/': FRAMES,
  'https://font.bench/': ARTICLE,
  'https://fontframes.bench/': FRAMES,
};
// Documents that run Owlread on each page: the page itself, plus its frames.
const DOCUMENTS = { 'https://article.bench/': 1, 'https://frames.bench/': 31, 'https://font.bench/': 1, 'https://fontframes.bench/': 31 };
const FONT_SITES = ['font.bench', 'fontframes.bench'];

/**
 * Whether the build names its idle worker. The change under test must, so idle time is never silently
 * counted as blocking; an older base build may not, and then its idle time counts as blocking (with a
 * warning), which only makes the base look slower.
 */
function hasIdleWorker(build) {
  return fs.readFileSync(path.join(build, 'text.js'), 'utf8').includes(IDLE_WORKER);
}

/** Owlread's script time on one page load: total and idle-time part, in ms. */
async function measure(context, url) {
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
    if (outer.callFrame.functionName.startsWith(IDLE_PREFIX)) idle += micros;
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
  for (const host of ['frames.bench', 'fontframes.bench']) {
    await context.route(`https://${host}/frame/*`, (route) => route.fulfill({ contentType: 'text/html', body: FRAME }));
  }
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  // Text size 150% everywhere, so every stage that runs on a normal page runs here.
  const meta = (id) => ({ id, updatedAt: 1000, deviceId: 'device-bench' });
  const data = {
    schemaVersion: 1,
    activeProfileId: 'profile-bench',
    consents: { sync: false },
    sites: FONT_SITES.map((host, index) => ({ ...meta(`site-bench-${index}`), host, wholeDomain: false, settings: { text: { font: 'atkinson' } } })),
    profiles: [{ ...meta('profile-bench'), name: 'Bench', preset: null, settings: { text: { sizePercent: 150 } } }],
  };
  await worker.evaluate((value) => chrome.storage.local.set({ data: value }), data);
  // The background stores the bundled font on start; measure only once it is there.
  await worker.evaluate(async () => {
    for (let tries = 0; tries < 100 && !(await chrome.storage.local.get('fonts')).fonts; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
  });
  return context;
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
// The fast end of the runs: noise on a shared machine only ever adds time, so comparing builds on it
// is steadier than on the median.
const lowerQuartile = (values) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 4)];
const ms = (value) => `${value.toFixed(2)} ms`;

async function main() {
  const baseIndex = process.argv.indexOf('--base');
  let base = baseIndex === -1 ? undefined : path.resolve(process.argv[baseIndex + 1], 'chrome-mv3');
  // Only the content script is measured: when it is the same file in both builds, a comparison could
  // only show noise, so only the budget is checked.
  if (base && fs.readFileSync(path.join(base, 'text.js')).equals(fs.readFileSync(path.join(HEAD, 'text.js')))) {
    console.log('The content script is the same in both builds: no comparison, budget only.');
    base = undefined;
  }
  const builds = { head: HEAD, ...(base ? { base } : {}) };
  // Both builds open side by side, measured turn about, so a busy moment on the machine hits both.
  const opened = {};
  for (const [name, build] of Object.entries(builds)) {
    if (!hasIdleWorker(build)) {
      if (name === 'head') throw new Error(`${IDLE_WORKER} not found in ${build}/text.js; update IDLE_WORKER`);
      console.log(`::warning::The base build has no ${IDLE_WORKER}; its idle time counts as blocking`);
    }
    opened[name] = await openBrowser(build);
  }
  // Measures the given pages in every build, turn about, and sums up each build's runs.
  const measurePages = async (urls) => {
    const runs = {};
    for (const name of Object.keys(builds)) runs[name] = Object.fromEntries(urls.map((url) => [url, []]));
    for (const url of urls) {
      // One warm-up load per build, not counted.
      for (const context of Object.values(opened)) await measure(context, url);
      for (let run = 0; run < RUNS; run++) {
        const order = Object.entries(opened);
        if (run % 2 === 1) order.reverse();
        for (const [name, context] of order) runs[name][url].push(await measure(context, url));
      }
    }
    const results = {};
    for (const [name, pages] of Object.entries(runs)) {
      results[name] = {};
      for (const [url, list] of Object.entries(pages)) {
        results[name][url] = {
          blocking: median(list.map((run) => run.total - run.idle)),
          idle: median(list.map((run) => run.idle)),
          // For comparing builds.
          fastBlocking: lowerQuartile(list.map((run) => run.total - run.idle)),
          fastTotal: lowerQuartile(list.map((run) => run.total)),
        };
      }
    }
    return results;
  };

  // Slowdowns of one page against the base: on total time, which stays steady, and on blocking time
  // with a wider margin, as how work splits between blocking and idle moves from run to run.
  const slowdowns = (results, url) => {
    const head = results.head[url];
    const was = results.base[url];
    const found = [];
    const change = was.fastTotal > 0 ? (head.fastTotal - was.fastTotal) / was.fastTotal : 0;
    if (change > SLOWDOWN && head.fastTotal - was.fastTotal >= NOISE_FLOOR) {
      found.push(`${url}: total time ${ms(was.fastTotal)} → ${ms(head.fastTotal)}, more than ${SLOWDOWN * 100}% slower`);
    }
    const blockingChange = was.fastBlocking > 0 ? (head.fastBlocking - was.fastBlocking) / was.fastBlocking : 0;
    if (blockingChange > SLOWDOWN && head.fastBlocking - was.fastBlocking >= BLOCKING_NOISE_FLOOR) {
      found.push(`${url}: blocking time ${ms(was.fastBlocking)} → ${ms(head.fastBlocking)}, more than ${SLOWDOWN * 100}% slower`);
    }
    return { found, change };
  };

  const urls = Object.keys(PAGES);
  const results = await measurePages(urls);
  const failures = [];
  console.log(`Owlread script time per page load, Chromium, median of ${RUNS} runs (builds compared on their fastest quarter):`);
  const slowPages = [];
  for (const url of urls) {
    const head = results.head[url];
    const perDocument = DOCUMENTS[url] > 1 ? ` (${ms(head.blocking / DOCUMENTS[url])} per document)` : '';
    let line = `  ${url.padEnd(27)} blocking ${ms(head.blocking)}${perDocument}, idle ${ms(head.idle)}`;
    if (results.base) {
      const was = results.base[url];
      const { found, change } = slowdowns(results, url);
      line += ` (base: blocking ${ms(was.blocking)}, idle ${ms(was.idle)}; total ${change >= 0 ? '+' : ''}${(change * 100).toFixed(0)}%)`;
      if (found.length > 0) slowPages.push(url);
    }
    console.log(line);
  }
  // A page that looks slower is measured again: on a shared machine one round can be off by 30% or more,
  // while a real slowdown shows both times.
  if (slowPages.length > 0) {
    console.log(`Measuring again: ${slowPages.join(', ')}`);
    const again = await measurePages(slowPages);
    for (const url of slowPages) {
      const first = slowdowns(results, url).found;
      const second = slowdowns(again, url);
      console.log(`  ${url.padEnd(27)} again: total ${second.change >= 0 ? '+' : ''}${(second.change * 100).toFixed(0)}%`);
      if (second.found.length > 0) failures.push(...first, ...second.found.map((text) => `${text} (measured again)`));
    }
  }
  for (const context of Object.values(opened)) await context.close();

  // The budget is in ms, so it depends on the machine: on CI runners the limit is CI_BUDGET, and going
  // over BUDGET there is a warning only.
  for (const url of urls) {
    const perDocument = results.head[url].blocking / DOCUMENTS[url];
    const limit = process.env.CI ? CI_BUDGET : BUDGET;
    if (perDocument > limit) failures.push(`${url}: blocking time ${ms(perDocument)} per document is over the ${limit} ms limit`);
    else if (perDocument > BUDGET) console.log(`::warning::${url}: blocking time ${ms(perDocument)} per document is over the ${BUDGET} ms budget (CI limit ${CI_BUDGET} ms)`);
  }

  if (failures.length > 0) {
    console.error(`Speed check failed:\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else console.log('Speed check passed.');
}

await main();
