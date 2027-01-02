// The text stage on real pages: settings apply live, frames follow the site, and the off switch
// leaves no trace (architecture 6.2, 7, rule 1).
import type { Page } from '@playwright/test';
import { expect, owlreadTrace, storedData, test, textZoom } from './fixtures';

// The content script sends no signal when it decides to do nothing, so the 300 ms wait is a
// heuristic. expectAlive then shows it was running on the same page: it sets a size the earlier
// data never had, so a style applied late by mistake can't pass for it.
async function expectUntouched(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  expect(await owlreadTrace(page)).toEqual({ attribute: null, values: 0 });
  expect(await textZoom(page)).toBe('1');
}

async function expectAlive(page: Page, setData: (data: unknown) => Promise<void>): Promise<void> {
  await setData(storedData(200));
  await expect.poll(() => textZoom(page)).toBe('2');
}

test('applies the profile text size and follows changes live', async ({ context, setData }) => {
  await setData(storedData(150));
  const page = await context.newPage();
  await page.goto('https://site.test/');
  await expect.poll(() => textZoom(page)).toBe('1.5');

  await setData(storedData(200));
  await expect.poll(() => textZoom(page)).toBe('2');
});

test('thickens letters with an outline, but not code or icons', async ({ context, setData }) => {
  const data = storedData(100);
  Object.assign(data.profiles[0]!.settings.text, { weight: 900 });
  await setData(data);
  const page = await context.newPage();
  await page.goto('https://site.test/');
  const stroke = (selector: string) => page.locator(selector).evaluate((element) => getComputedStyle(element).webkitTextStrokeWidth);
  await expect.poll(() => stroke('#text')).not.toBe('0px');
  await page.evaluate(() => {
    const paragraph = document.getElementById('text')!;
    paragraph.insertAdjacentElement('beforeend', Object.assign(document.createElement('code'), { id: 'code', textContent: 'x = 1' }));
    paragraph.insertAdjacentElement('beforeend', Object.assign(document.createElement('span'), { id: 'icon', className: 'material-symbols', textContent: 'home' }));
  });
  expect(await stroke('#code')).toBe('0px');
  expect(await stroke('#icon')).toBe('0px');
  // Smaller text inside gets an outline in proportion to its own size, not the paragraph's.
  await page.evaluate(() => {
    const small = Object.assign(document.createElement('small'), { id: 'small', textContent: 'note' });
    small.style.fontSize = '8px';
    document.getElementById('text')!.append(small);
  });
  expect(await stroke('#small')).toBe(`${8 * 0.075}px`);
});

test('draws text in the bundled Atkinson Hyperlegible, with no extension address on the page', async ({ context, setData }) => {
  const data = storedData(100);
  Object.assign(data.profiles[0]!.settings.text, { font: 'atkinson' });
  await setData(data);
  const page = await context.newPage();
  await page.goto('https://site.test/');
  // The font the browser really used for the paragraph.
  const cdp = await context.newCDPSession(page);
  const rendered = async () => {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#text' });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    return fonts.map((font) => font.familyName);
  };
  await expect.poll(rendered).toEqual(['Atkinson Hyperlegible']);
  // Drawn with the faces Owlread added, not a copy installed on the machine.
  expect(await page.evaluate(() => [...document.fonts].filter((face) => face.family === 'Atkinson Hyperlegible' && face.status === 'loaded').length)).toBe(4);
  // The stand-in comes as CSS in Owlread's values element.
  expect(await page.locator('style[data-owlread-values]').evaluate((element) => element.textContent?.includes('Atkinson Hyperlegible Fallback'))).toBe(true);
  const visible = await page.evaluate(() => ({
    urls: performance.getEntries().filter((entry) => entry.name.includes('extension://')).length,
    markup: document.documentElement.outerHTML.includes('extension://'),
  }));
  expect(visible).toEqual({ urls: 0, markup: false });

  // The stand-in used until the font arrives breaks lines like Atkinson, so nothing re-wraps (rule 4).
  const lines = await page.evaluate(async () => {
    await document.fonts.ready;
    const text = 'Keratoconus is an eye disorder in which the cornea, the transparent front part of the eye, gradually thins and bulges outward into a cone shape. This causes distorted vision, including blurry vision, double vision, increased nearsightedness, irregular astigmatism and light sensitivity. '.repeat(3);
    const count = (family: string, weight: string) => {
      const box = document.createElement('div');
      Object.assign(box.style, { width: '560px', fontSize: '18px', lineHeight: '24px', fontFamily: family, fontWeight: weight, position: 'absolute', visibility: 'hidden' });
      box.textContent = text;
      document.body.append(box);
      const result = Math.round(box.getBoundingClientRect().height / 24);
      box.remove();
      return result;
    };
    return {
      regular: [count('"Atkinson Hyperlegible"', '400'), count('"Atkinson Hyperlegible Fallback"', '400')],
      bold: [count('"Atkinson Hyperlegible"', '700'), count('"Atkinson Hyperlegible Fallback"', '700')],
    };
  });
  // Atkinson and its stand-in take the same lines. (Plain Verdana takes more where it is installed;
  // Linux CI machines have only its look-alike, so that isn't checked.)
  expect(Math.abs(lines.regular[0]! - lines.regular[1]!)).toBeLessThanOrEqual(1);
  expect(Math.abs(lines.bold[0]! - lines.bold[1]!)).toBeLessThanOrEqual(1);

  // Another font chosen: the bundled one leaves the page.
  Object.assign(data.profiles[0]!.settings.text, { font: 'verdana' });
  await setData(data);
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter((face) => face.family.includes('Atkinson')).length)).toBe(0);

  // Quick switching (on, off, on) still ends with the whole font.
  const faces = () => page.evaluate(() => [...document.fonts].filter((face) => face.family === 'Atkinson Hyperlegible' && face.status === 'loaded').length);
  Object.assign(data.profiles[0]!.settings.text, { font: 'atkinson' });
  await setData(data);
  Object.assign(data.profiles[0]!.settings.text, { font: 'verdana' });
  await setData(data);
  Object.assign(data.profiles[0]!.settings.text, { font: 'atkinson' });
  await setData(data);
  await expect.poll(faces).toBe(4);
});

test('styles an about:blank frame like its page', async ({ context, setData }) => {
  await setData(storedData(150));
  const page = await context.newPage();
  await page.goto('https://site.test/');
  const frame = page.frameLocator('#blank');
  await expect.poll(() => frame.locator('p').evaluate((element) => getComputedStyle(element).zoom)).toBe('1.5');
});

test('leaves no trace on a site that is switched off, including its frames', async ({ context, setData }) => {
  await setData(storedData(150, [{ host: 'site.test', enabled: false }]));
  const page = await context.newPage();
  await page.goto('https://site.test/');
  await expectUntouched(page);
  const frame = page.frames()[1]!;
  expect(await owlreadTrace(frame)).toEqual({ attribute: null, values: 0 });
  await expectAlive(page, setData);
  await expect.poll(() => textZoom(frame)).toBe('2');
});

test('a whole-domain off switch covers subdomains', async ({ context, setData }) => {
  await setData(storedData(150, [{ host: 'site.test', wholeDomain: true, enabled: false }]));
  const page = await context.newPage();
  await page.goto('https://news.site.test/');
  await expectUntouched(page);
  await expectAlive(page, setData);
});

test('changes nothing when every setting is at its default', async ({ context, setData }) => {
  await setData(undefined);
  const page = await context.newPage();
  await page.goto('https://site.test/');
  await expectUntouched(page);
  await expectAlive(page, setData);
});

// Page watcher (7): pages that rewrite <html> or <head> get the current style back.
test.describe('page watcher', () => {
  test.beforeEach(async ({ setData }) => {
    await setData(storedData(150));
  });

  test('keeps the values element in <head>', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://site.test/');
    await expect.poll(() => textZoom(page)).toBe('1.5');
    expect(await page.evaluate(() => document.querySelector('style[data-owlread-values]')?.parentElement === document.head)).toBe(true);
  });

  test('puts the root attribute back when the page removes it', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://site.test/');
    await expect.poll(() => textZoom(page)).toBe('1.5');
    await page.evaluate(() => document.documentElement.removeAttribute('data-owlread'));
    await expect.poll(() => textZoom(page)).toBe('1.5');
    expect(await owlreadTrace(page)).toEqual({ attribute: 'size', values: 1 });
  });

  test('puts the values back when the page replaces its head', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://site.test/');
    await expect.poll(() => textZoom(page)).toBe('1.5');
    await page.evaluate(() => document.documentElement.replaceChild(document.createElement('head'), document.head));
    await expect.poll(() => page.evaluate(() => document.querySelector('style[data-owlread-values]')?.parentElement === document.head)).toBe(true);
    expect(await textZoom(page)).toBe('1.5');
  });

  test('styles a page rewritten with document.open()', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://site.test/');
    await expect.poll(() => textZoom(page)).toBe('1.5');
    await page.evaluate(() => {
      document.open();
      // The test plays a page that rewrites itself; Owlread's own code never calls document.write.
      // eslint-disable-next-line no-restricted-syntax
      document.write('<!doctype html><html><head></head><body><p id="text">Rewritten</p></body></html>');
      document.close();
    });
    await expect.poll(() => textZoom(page)).toBe('1.5');
  });

  test('keeps watching while the page adds many elements to its head', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://site.test/');
    await expect.poll(() => textZoom(page)).toBe('1.5');
    // 20 separate batches within a second, each its own observer callback: none may count as a repair.
    await page.evaluate(async () => {
      for (let i = 0; i < 20; i++) {
        document.head.append(document.createElement('meta'));
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    });
    await page.evaluate(() => document.documentElement.removeAttribute('data-owlread'));
    await expect.poll(() => textZoom(page)).toBe('1.5');
  });

  test('stops instead of fighting a page that keeps removing its changes', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://site.test/');
    await expect.poll(() => textZoom(page)).toBe('1.5');
    // The page's own observer removes the attribute every time it comes back, and counts how often.
    await page.evaluate(() => {
      const root = document.documentElement;
      const counter = window as unknown as { restored: number };
      counter.restored = 0;
      new MutationObserver(() => {
        if (root.hasAttribute('data-owlread')) {
          counter.restored++;
          root.removeAttribute('data-owlread');
        }
      }).observe(root, { attributes: true, attributeFilter: ['data-owlread'] });
      root.removeAttribute('data-owlread');
    });
    const restored = () => page.evaluate(() => (window as unknown as { restored: number }).restored);
    // A few repairs, then Owlread gives up: the count stops growing and stays small.
    await page.waitForTimeout(500);
    const settled = await restored();
    await page.waitForTimeout(500);
    expect(await restored()).toBe(settled);
    expect(settled).toBeGreaterThan(0);
    expect(settled).toBeLessThanOrEqual(11);
  });
});

// Keeping the reader's place (6.2): the text under the reader stays where it was on screen.
test.describe("reader's place", () => {
  const zoomOf = (page: Page, id: string) => page.locator(`#${id}`).evaluate((element) => getComputedStyle(element).zoom);
  // The character on the reading line is noted once (window.mark) and measured again after the change.
  const lineTop = (page: Page) =>
    page.evaluate(() => {
      const state = window as unknown as { mark?: Range };
      if (!state.mark) {
        const line = window.innerHeight / 3;
        const position = document.caretPositionFromPoint(window.innerWidth / 2, line)!;
        const range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.setEnd(position.offsetNode, position.offset + 1);
        state.mark = range;
      }
      return Math.round(state.mark.getBoundingClientRect().top);
    });

  /** Opens host at size from, puts paragraph 40 on the reading line (shifted by offset px), then changes the size. */
  async function changeSize(page: Page, setData: (data: unknown) => Promise<void>, host: string, from: number, to: number, offset = 0) {
    await setData(storedData(from));
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto(`https://${host}/`);
    await expect.poll(() => zoomOf(page, 'p40')).toBe(String(from / 100));
    await page.evaluate((shift) => {
      const paragraph = document.getElementById('p40')!;
      const panel = document.getElementById('panel');
      const top = paragraph.getBoundingClientRect().top - window.innerHeight / 3 + shift;
      if (panel) panel.scrollBy(0, top);
      else window.scrollBy(0, top);
    }, offset);
    const before = await lineTop(page);
    await setData(storedData(to));
    await expect.poll(() => zoomOf(page, 'p40')).toBe(String(to / 100));
    return { before, after: await lineTop(page) };
  }

  // Within a few pixels, far less than a line; without this the text moves thousands of pixels.
  const TOLERANCE = 8;

  for (const [from, to] of [
    [100, 150],
    [150, 100],
    [100, 300],
  ] as const) {
    test(`stays in view when the size goes from ${from}% to ${to}%`, async ({ context, setData }) => {
      const page = await context.newPage();
      const { before, after } = await changeSize(page, setData, 'long.test', from, to);
      expect(Math.abs(after - before)).toBeLessThanOrEqual(TOLERANCE);
    });
  }

  test('keeps a line in the middle of a paragraph in place', async ({ context, setData }) => {
    const page = await context.newPage();
    // The reading line falls inside paragraph 40, not at its top.
    const { before, after } = await changeSize(page, setData, 'long.test', 100, 200, 40);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(TOLERANCE);
  });

  test('finds the text when the reading line falls between paragraphs', async ({ context, setData }) => {
    const page = await context.newPage();
    // 20 px above paragraph 40: in the gap, over the wrapper.
    const { before, after } = await changeSize(page, setData, 'gaps.test', 100, 200, -20);
    // The nearest text is used, so it may sit a little off the line, but within a line of text.
    expect(Math.abs(after - before)).toBeLessThanOrEqual(40);
  });

  // Known limit: the article under such a box isn't kept either, as the probes only see the box.
  test('skips text in a fixed box on the reading line', async ({ context, setData }) => {
    const page = await context.newPage();
    await setData(storedData(100));
    await page.goto('https://fixed.test/');
    await page.evaluate(() => window.scrollTo(0, 3000));
    const before = await page.evaluate(() => window.scrollY);
    await setData(storedData(200));
    await expect.poll(() => zoomOf(page, 'p40')).toBe('2');
    // Text inside a fixed box can't hold the reader's place, so the page doesn't scroll at all.
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('scrolls the panel that scrolls on an app-shell page', async ({ context, setData }) => {
    const page = await context.newPage();
    const { before, after } = await changeSize(page, setData, 'shell.test', 100, 150);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(TOLERANCE);
  });

  test('scrolls a fixed overlay that scrolls itself', async ({ context, setData }) => {
    const page = await context.newPage();
    const { before, after } = await changeSize(page, setData, 'overlay.test', 100, 200);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(TOLERANCE);
  });

  test('scrolls the page when <body> is set to scroll', async ({ context, setData }) => {
    const page = await context.newPage();
    const { before, after } = await changeSize(page, setData, 'body.test', 100, 200);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(TOLERANCE);
  });

  test('scrolls <body> when <html> does not scroll', async ({ context, setData }) => {
    const page = await context.newPage();
    await setData(storedData(100));
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto('https://shellbody.test/');
    await expect.poll(() => zoomOf(page, 'p40')).toBe('1');
    await page.evaluate(() => {
      const paragraph = document.getElementById('p40')!;
      document.body.scrollBy(0, paragraph.getBoundingClientRect().top - window.innerHeight / 3);
    });
    const before = await lineTop(page);
    await setData(storedData(200));
    await expect.poll(() => zoomOf(page, 'p40')).toBe('2');
    expect(Math.abs((await lineTop(page)) - before)).toBeLessThanOrEqual(TOLERANCE);
  });

  test('scrolls the page when a code block at its top is on the reading line', async ({ context, setData }) => {
    await setData(storedData(100));
    const page = await context.newPage();
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto('https://code.test/');
    await expect.poll(() => zoomOf(page, 'p40')).toBe('1');
    await page.evaluate(() => {
      const code = document.getElementById('code')!;
      window.scrollBy(0, code.getBoundingClientRect().top + 100 - window.innerHeight / 3);
    });
    const before = await lineTop(page);
    await setData(storedData(200));
    await expect.poll(() => zoomOf(page, 'p40')).toBe('2');
    expect(Math.abs((await lineTop(page)) - before)).toBeLessThanOrEqual(TOLERANCE);
  });

  test('does not scroll a page that is at the top', async ({ context, setData }) => {
    await setData(storedData(100));
    const page = await context.newPage();
    await page.goto('https://long.test/');
    await setData(storedData(150));
    await expect.poll(() => zoomOf(page, 'p0')).toBe('1.5');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

// Shadow roots (7): text inside open roots gets the same styles, from the content script only.
test.describe('shadow roots', () => {
  /** Effective zoom (with every ancestor's zoom) of the first .inner paragraph in a host's root. */
  const innerZoom = (page: Page, hostId: string, outer?: string) =>
    page.evaluate(
      ([id, nestedIn]) => {
        const scope = nestedIn ? document.getElementById(nestedIn)!.shadowRoot! : document;
        // null until the component has its root, so polls keep waiting.
        const root = scope.querySelector(`#${id}`)?.shadowRoot;
        const paragraph = root?.querySelector('.inner') as (HTMLElement & { currentCSSZoom: number }) | null | undefined;
        return paragraph?.currentCSSZoom ?? null;
      },
      [hostId, outer] as const,
    );
  const sheetCount = (page: Page, hostId: string, outer?: string) =>
    page.evaluate(
      ([id, nestedIn]) => {
        const scope = nestedIn ? document.getElementById(nestedIn)!.shadowRoot! : document;
        return scope.querySelector(`#${id}`)!.shadowRoot!.adoptedStyleSheets.length;
      },
      [hostId, outer] as const,
    );
  const effectiveZoom = (page: Page, selector: string) =>
    page.locator(selector).evaluate((element) => (element as HTMLElement & { currentCSSZoom: number }).currentCSSZoom);

  test.beforeEach(async ({ setData }) => {
    await setData(storedData(150));
  });

  test('styles text in open roots already on the page, nested and declarative ones too', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    await expect.poll(() => innerZoom(page, 'host')).toBe(1.5);
    await expect.poll(() => innerZoom(page, 'nested', 'outer')).toBe(1.5);
    await expect.poll(() => innerZoom(page, 'declarative')).toBe(1.5);
  });

  test('styles roots on elements the page adds later', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    await expect.poll(() => innerZoom(page, 'host')).toBe(1.5);
    await page.evaluate(() => {
      const added = document.createElement('x-article');
      added.id = 'added';
      document.body.append(added);
    });
    await expect.poll(() => innerZoom(page, 'added')).toBe(1.5);
  });

  test('never zooms twice: inside a page paragraph, or page text slotted into a component paragraph', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    // Both roots have the sheet first, so the checks below can't pass before the walk reaches them.
    await expect.poll(() => sheetCount(page, 'inside')).toBe(1);
    await expect.poll(() => sheetCount(page, 'card')).toBe(1);
    expect(await innerZoom(page, 'inside')).toBe(1.5);
    expect(await effectiveZoom(page, '#slotted')).toBe(1.5);
  });

  test('styles a component whose definition loads after it is on the page', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    await expect.poll(() => innerZoom(page, 'host')).toBe(1.5);
    await page.evaluate(() => {
      const lazy = document.createElement('x-lazy');
      lazy.id = 'lazy';
      document.body.append(lazy);
      setTimeout(() => {
        customElements.define(
          'x-lazy',
          class extends HTMLElement {
            constructor() {
              super();
              const paragraph = document.createElement('p');
              paragraph.className = 'inner';
              paragraph.textContent = 'Defined late.';
              this.attachShadow({ mode: 'open' }).append(paragraph);
            }
          },
        );
      }, 500);
    });
    await expect.poll(() => innerZoom(page, 'lazy'), { timeout: 8_000 }).toBe(1.5);
  });

  test('styles components on a page that never finishes loading', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://hanging.test/', { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
    await expect.poll(() => innerZoom(page, 'host'), { timeout: 8_000 }).toBe(1.5);
  });

  test('follows a component moved into or out of a paragraph', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    await expect.poll(() => innerZoom(page, 'moved')).toBe(1.5);
    await page.evaluate(() => document.getElementById('wrapper')!.append(document.getElementById('moved')!));
    await expect.poll(() => innerZoom(page, 'moved')).toBe(1.5);
    await page.evaluate(() => document.getElementById('mover')!.append(document.getElementById('moved')!));
    await expect.poll(() => innerZoom(page, 'moved')).toBe(1.5);
  });

  test('puts its sheet back when the page replaces a root\'s sheets', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    await expect.poll(() => innerZoom(page, 'host')).toBe(1.5);
    // The page's own sheet replaces ours, then the component is re-added, as a re-render would do.
    await page.evaluate(() => {
      const host = document.getElementById('host')!;
      host.shadowRoot!.adoptedStyleSheets = [new CSSStyleSheet()];
      document.body.append(host);
    });
    await expect.poll(() => innerZoom(page, 'host')).toBe(1.5);
  });

  test('follows changes and removes its sheets from every root when Owlread is turned off', async ({ context, setData }) => {
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    await expect.poll(() => innerZoom(page, 'host')).toBe(1.5);
    await setData(storedData(200));
    await expect.poll(() => innerZoom(page, 'host')).toBe(2);
    await setData(storedData(150, [{ host: 'shadow.test', enabled: false }]));
    await expect.poll(() => innerZoom(page, 'host')).toBe(1);
    for (const [id, outer] of [['host'], ['outer'], ['nested', 'outer'], ['inside'], ['card'], ['declarative']] as const) {
      expect(await sheetCount(page, id, outer)).toBe(0);
    }
  });

  test('adds nothing to shadow roots on a site that is switched off', async ({ context, setData }) => {
    await setData(storedData(150, [{ host: 'shadow.test', enabled: false }]));
    const page = await context.newPage();
    await page.goto('https://shadow.test/');
    await page.waitForTimeout(300);
    expect(await sheetCount(page, 'host')).toBe(0);
    await setData(storedData(150));
    await expect.poll(() => innerZoom(page, 'host')).toBe(1.5);
  });
});
