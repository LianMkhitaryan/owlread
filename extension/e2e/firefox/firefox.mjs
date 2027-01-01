// Firefox end-to-end harness (architecture 11): Playwright can't load extensions in Firefox, so this
// drives Firefox over WebDriver BiDi with Node's built-in WebSocket, with no extra packages. It installs
// a copy of the built extension with a test-only settings hook, and serves test pages on 127.0.0.1.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A file path, so checkouts with spaces and Windows paths work.
const BUILD = fileURLToPath(new URL('../../.output/firefox-mv3', import.meta.url));
const FIREFOX =
  process.env.FIREFOX ??
  { darwin: '/Applications/Firefox.app/Contents/MacOS/firefox', win32: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' }[process.platform] ??
  'firefox';
// Every BiDi call settles within this time, so a stuck Firefox fails the test instead of hanging CI.
const CALL_TIMEOUT = 15_000;

/**
 * Starts Firefox with the extension and a local site serving pages by path.
 * @param {Record<string, string>} pages HTML by path, such as { '/article': '<!doctype html>...' }
 */
export async function startFirefox(pages) {
  if (!fs.existsSync(BUILD)) throw new Error(`No Firefox build at ${BUILD}: run pnpm build first`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'owlread-firefox-'));
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let firefox;
  /** @type {WebSocket | undefined} */
  let socket;
  const server = http.createServer((request, response) => {
    const page = pages[new URL(request.url ?? '/', 'http://localhost').pathname] ?? '<!doctype html><title>hook</title>';
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(page);
  });

  // Stops Firefox (waiting for it to exit, so its profile can be removed), the server and the files.
  const cleanUp = async () => {
    socket?.close();
    if (firefox && firefox.exitCode === null) {
      const exited = new Promise((resolve) => firefox.once('exit', resolve));
      firefox.kill();
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5_000))]);
      if (firefox.exitCode === null) firefox.kill('SIGKILL');
    }
    server.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;

    // Test copy only: the background takes settings from the address of a hook page, as tests can't
    // reach the extension's storage over BiDi. Never part of a real build.
    const extension = path.join(work, 'extension');
    fs.cpSync(BUILD, extension, { recursive: true });
    fs.appendFileSync(
      path.join(extension, 'background.js'),
      `\nbrowser.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete' || !tab.url?.startsWith('${origin}/__owlread/set?')) return;
  const { id, data } = JSON.parse(decodeURIComponent(new URL(tab.url).hash.slice(1)));
  if (data === null) await browser.storage.local.remove('data');
  else await browser.storage.local.set({ data });
  await browser.tabs.update(tabId, { url: '${origin}/__owlread/done?' + id });
});\n`,
    );

    const profile = path.join(work, 'profile');
    fs.mkdirSync(profile);
    firefox = spawn(FIREFOX, ['-headless', '--remote-debugging-port', '0', '-profile', profile, '-no-remote'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const started = firefox;
    const address = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Firefox did not start WebDriver BiDi in 30 s')), 30_000);
      const read = (chunk) => {
        const match = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(String(chunk));
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      };
      started.stdout.on('data', read);
      started.stderr.on('data', read);
      const fail = (message) => {
        clearTimeout(timer);
        reject(new Error(message));
      };
      started.once('error', (error) => fail(`Could not start Firefox at ${FIREFOX}: ${error.message}`));
      started.once('exit', (code) => fail(`Firefox exited with ${code}`));
    });

    const connection = new WebSocket(`${address}/session`);
    socket = connection;
    await new Promise((resolve, reject) => {
      connection.onopen = resolve;
      connection.onerror = () => reject(new Error('Could not connect to Firefox'));
    });
    let nextId = 1;
    const pending = new Map();
    connection.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      const waiting = message.id === undefined ? undefined : pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.type === 'error') waiting.reject(new Error(`${message.error}: ${message.message}`));
      else waiting.resolve(message.result);
    };
    // Firefox gone: every waiting call fails at once instead of hanging.
    connection.onclose = () => {
      for (const waiting of pending.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(new Error('Firefox closed the connection'));
      }
      pending.clear();
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        if (connection.readyState !== WebSocket.OPEN) {
          reject(new Error(`Firefox is not connected (${method})`));
          return;
        }
        const id = nextId++;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`${method} took longer than ${CALL_TIMEOUT} ms`));
        }, CALL_TIMEOUT);
        pending.set(id, { resolve, reject, timer });
        connection.send(JSON.stringify({ id, method, params }));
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

    /**
     * Replaces Owlread's stored data (null removes it), through the hook tab. Each change has its own
     * id, which the hook sends back, so a late answer to an earlier try is never mistaken for this one.
     * Asks again if there is no answer after 2 s, in case the background was still starting.
     */
    let changes = 0;
    async function setData(data) {
      const id = ++changes;
      // The try number is in the query, so each try is a real page load the hook sees, not only a
      // change of the fragment.
      const url = (attempt) => `${origin}/__owlread/set?try=${attempt}#${encodeURIComponent(JSON.stringify({ id, data }))}`;
      const answered = async () => {
        const { result } = await send('script.evaluate', { target: { context: hook }, expression: 'location.pathname + location.search', awaitPromise: false });
        return result.value === `/__owlread/done?${id}`;
      };
      for (let attempt = 0; attempt < 3; attempt++) {
        // The hook's own redirect may cut this navigation short; that is not an error.
        await send('browsingContext.navigate', { context: hook, url: url(attempt), wait: 'none' }).catch(() => {});
        for (let tries = 0; tries < 40; tries++) {
          if (await answered().catch(() => false)) return;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      throw new Error('The settings hook did not answer');
    }

    async function close() {
      await send('session.end').catch(() => {});
      await cleanUp();
    }

    return { version: session.capabilities.browserVersion, newTab, setData, close };
  } catch (error) {
    await cleanUp();
    throw error;
  }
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
