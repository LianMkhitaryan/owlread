// Firefox end-to-end harness (architecture 11): Playwright can't load extensions in Firefox, so this
// drives Firefox over WebDriver BiDi with Node's built-in WebSocket, with no extra packages. It installs
// a copy of the built extension with a test-only settings hook, and serves test pages on 127.0.0.1.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const BUILD = new URL('../../.output/firefox-mv3', import.meta.url).pathname;
const FIREFOX = process.env.FIREFOX ?? (process.platform === 'darwin' ? '/Applications/Firefox.app/Contents/MacOS/firefox' : 'firefox');

/**
 * Starts Firefox with the extension and a local site serving pages by path.
 * @param {Record<string, string>} pages HTML by path, such as { '/article': '<!doctype html>...' }
 */
export async function startFirefox(pages) {
  if (!fs.existsSync(BUILD)) throw new Error(`No Firefox build at ${BUILD}: run pnpm build first`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'owlread-firefox-'));
  const server = http.createServer((request, response) => {
    const page = pages[new URL(request.url ?? '/', 'http://localhost').pathname] ?? '<!doctype html><title>hook</title>';
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(page);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  // Test copy only: the background takes settings from the address of a hook page, as tests can't
  // reach the extension's storage over BiDi. Never part of a real build.
  const extension = path.join(work, 'extension');
  fs.cpSync(BUILD, extension, { recursive: true });
  fs.appendFileSync(
    path.join(extension, 'background.js'),
    `\nbrowser.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete' || !tab.url?.startsWith('${origin}/__owlread/set#')) return;
  const value = JSON.parse(decodeURIComponent(new URL(tab.url).hash.slice(1)));
  if (value === null) await browser.storage.local.remove('data');
  else await browser.storage.local.set({ data: value });
  await browser.tabs.update(tabId, { url: '${origin}/__owlread/done' });
});\n`,
  );

  const profile = path.join(work, 'profile');
  fs.mkdirSync(profile);
  const firefox = spawn(FIREFOX, ['-headless', '--remote-debugging-port', '0', '-profile', profile, '-no-remote'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const address = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Firefox did not start WebDriver BiDi in 30 s')), 30_000);
    const read = (chunk) => {
      const match = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(String(chunk));
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };
    firefox.stdout.on('data', read);
    firefox.stderr.on('data', read);
    firefox.on('exit', (code) => reject(new Error(`Firefox exited with ${code}`)));
  });

  const socket = new WebSocket(`${address}/session`);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('Could not connect to Firefox'));
  });
  let nextId = 1;
  const pending = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    const waiting = message.id === undefined ? undefined : pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.type === 'error') waiting.reject(new Error(`${message.error}: ${message.message}`));
    else waiting.resolve(message.result);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  const session = await send('session.new', { capabilities: {} });
  await send('webExtension.install', { extensionData: { type: 'path', path: extension } });
  const { contexts } = await send('browsingContext.getTree', {});
  const hook = contexts[0].context;

  /** A tab for one test. */
  async function newTab() {
    const { context } = await send('browsingContext.create', { type: 'tab' });
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send('script.evaluate', {
        target: { context },
        expression,
        awaitPromise: true,
        resultOwnership: 'none',
        serializationOptions: { maxObjectDepth: 3 },
      });
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return fromRemote(result);
    };
    return {
      goto: (pathname) => send('browsingContext.navigate', { context, url: `${origin}${pathname}`, wait: 'complete' }),
      evaluate,
      close: () => send('browsingContext.close', { context }),
    };
  }

  /** Replaces Owlread's stored data (null removes it), through the hook tab. */
  async function setData(data) {
    await send('browsingContext.navigate', { context: hook, url: `${origin}/__owlread/set#${encodeURIComponent(JSON.stringify(data))}`, wait: 'complete' });
    for (let tries = 0; tries < 100; tries++) {
      const { result } = await send('script.evaluate', { target: { context: hook }, expression: 'location.pathname', awaitPromise: false });
      if (result.value === '/__owlread/done') return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('The settings hook did not answer');
  }

  async function close() {
    await send('session.end').catch(() => {});
    socket.close();
    firefox.kill();
    server.close();
    fs.rmSync(work, { recursive: true, force: true });
  }

  return { version: session.capabilities.browserVersion, newTab, setData, close };
}

/** Plain values from a BiDi remote value: strings, numbers, booleans, null, arrays and objects. */
function fromRemote(value) {
  switch (value.type) {
    case 'undefined':
    case 'null':
      return null;
    case 'string':
    case 'number':
    case 'boolean':
      return value.value;
    case 'array':
      return value.value.map(fromRemote);
    case 'object':
      return Object.fromEntries(value.value.map(([key, item]) => [key, fromRemote(item)]));
    default:
      return value.type;
  }
}

/** Polls check until it returns expected (compared as JSON), or fails after timeout ms. */
export async function waitFor(check, expected, timeout = 5_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await check();
    if (JSON.stringify(last) === JSON.stringify(expected)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Expected ${JSON.stringify(expected)}, last value ${JSON.stringify(last)}`);
}

const meta = (id) => ({ id, updatedAt: 1000, deviceId: 'device-e2e' });

/** Stored data with one active profile at this size and the given per-site overrides. */
export function storedData(sizePercent, sites = []) {
  return {
    schemaVersion: 1,
    activeProfileId: 'profile-e2e',
    consents: { sync: false },
    profiles: [{ ...meta('profile-e2e'), name: 'Test', preset: null, settings: { text: { sizePercent } } }],
    sites: sites.map((site, index) => ({ ...meta(`site-e2e-${index}`), host: site.host, wholeDomain: site.wholeDomain ?? false, settings: { enabled: site.enabled } })),
  };
}
