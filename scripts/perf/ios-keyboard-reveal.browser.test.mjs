import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

/**
 * In the iOS app the keyboard lies over the page, so a focused field it would
 * cover scrolls into the part that stays visible. One scroll does it, and the
 * page has the room for it: iOS scrolls past the end of a page when asked to
 * and then puts it back, which Chrome doesn't show.
 */
const HEIGHT = 800;
const KEYBOARD_TOP = 464;
const GAP = 12;
const FOOTER = 60;
const FADE = 48;

const createRevealFixture = async () => {
  const fixture = createFixtureDir('ios-keyboard-reveal');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'keyboard.ts'), `
    const listeners = window.keyboardListeners = {};
    export const Keyboard = {
      setAccessoryBarVisible: async () => {},
      addListener: async (name, listener) => { listeners[name] = listener; return { remove: async () => {} }; },
    };
  `);
  writeFileSync(path.join(fixture, 'native.ts'), `
    export const Style = {};
    const nothing = new Proxy({}, { get: (_, name) => name === 'then' ? undefined : async () => ({ remove: async () => {} }) });
    export { nothing as StatusBar, nothing as App };
    export const Capacitor = window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
    export const registerPlugin = () => nothing;
    export const useNativeWindowBackground = () => {};
  `);
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { useNativeMobileChrome } from '@/apps/mobileNativeChrome';
    import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
    import '@/index.css';

    const Page = () => {
      useNativeMobileChrome();
      const [{ above, below, height = 36, drawer, dialog, card, sidebar, editor }, show] = React.useState({ above: 0, below: 0 });
      React.useEffect(() => { window.show = show; }, []);
      const content = (
        <>
          <header style={{ height: 100, flexShrink: 0 }} />
          <ScrollableOverlay key={String(drawer)} outerClassName="flex-1 min-h-0" disableHorizontal useScrollShadow={drawer} data-page>
            <div style={{ height: above }} />
            {editor ? <div data-editor style={{ height: editor, overflowY: 'auto' }}>
              <div data-field contentEditable suppressContentEditableWarning>{Array.from({ length: 40 }, (_, line) => <div key={line} style={{ height: 30 }}>Line</div>)}</div>
            </div> : <input data-field style={{ display: 'block', height }} />}
            <div style={{ height: below }} />
          </ScrollableOverlay>
          {drawer ? <footer data-keyboard-rider={sidebar ? undefined : ''} style={{ height: ${FOOTER}, flexShrink: 0 }} /> : null}
        </>
      );
      if (sidebar) return <div className="oc-mobile-app-shell flex h-[100dvh] flex-row"><aside className="oc-ipad-sidebar relative flex h-full w-full shrink-0 flex-col overflow-hidden">{content}</aside></div>;
      if (card) return <div className="oc-keyboard-inset-surface fixed inset-0 flex items-center"><div data-keyboard-rider="0.5" className="w-full"><section className="flex flex-col" style={{ height: card }}>{content}</section></div></div>;
      return <section data-keyboard-rider={dialog ? '1' : undefined} className="oc-keyboard-inset-surface fixed inset-0 z-50 flex flex-col">{content}</section>;
    };
    createRoot(document.getElementById('root')).render(<Page />);
  `);
  const stub = (name, file) => ({ find: name, replacement: path.join(fixture, file) });
  return { fixture, ...await serveFixture({ root: fixture, aliases: [stub('@capacitor/keyboard', 'keyboard.ts'), ...['@capacitor/core', '@capacitor/status-bar', '@capacitor/app', /^.*\/useNativeWindowBackground$/].map((name) => stub(name, 'native.ts'))] }) };
};

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

const options = { skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000 };
let fixture;
let browser;
let client;

const evaluate = async (expression) => {
  const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
  return result.result.value;
};

before(async () => {
  if (!chrome) return;
  fixture = await createRevealFixture();
  const port = await reservePort();
  browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const target = await createPageTarget(port);
  client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send('Page.enable');
  await client.send('Emulation.setDeviceMetricsOverride', { width: 375, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
  const loaded = client.once('Page.loadEventFired');
  await client.send('Page.navigate', { url: fixture.url });
  await loaded;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && !(await evaluate('Boolean(window.show && window.keyboardListeners?.keyboardWillHide)'))) await wait(50);
}, { timeout: 120_000 });

after(async () => {
  client?.close();
  if (browser && browser.exitCode === null) {
    const exited = once(browser, 'exit');
    browser.kill('SIGTERM');
    await Promise.race([exited, wait(3_000)]);
    if (browser.exitCode === null) browser.kill('SIGKILL');
  }
  await fixture?.close();
});

const typeInto = (page) => evaluate(`(async () => {
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  document.activeElement?.blur();
  window.keyboardListeners.keyboardWillHide();
  await pause(600);
  document.documentElement.classList.toggle('mobile-pointer', ${Boolean(page.sidebar)});
  window.show(${JSON.stringify(page)});
  await pause(100);
  const scroller = document.querySelector('[data-page]');
  const field = document.querySelector('[data-field]');
  const editor = document.querySelector('[data-editor]');
  const line = editor && document.createRange();
  line?.selectNodeContents(field.children[${page.line ?? 0}]);
  const boxes = [scroller, editor].filter(Boolean);
  const scrolls = [];
  for (const box of boxes) {
    box.scrollTop = 0;
    box.scrollBy = (options) => {
      scrolls.push({ scrolled: box === scroller ? 'page' : 'box', asked: options.top, room: box.scrollHeight - box.clientHeight - box.scrollTop });
      Element.prototype.scrollBy.call(box, options);
    };
  }
  const written = () => {
    const { top, bottom } = (line ?? field).getBoundingClientRect();
    return { top, bottom };
  };
  const start = written();
  field.focus({ preventScroll: true });
  if (line) {
    getSelection().removeAllRanges();
    getSelection().addRange(line);
  }
  window.keyboardListeners.keyboardWillShow({ keyboardHeight: ${HEIGHT - KEYBOARD_TOP} });
  await pause(1300);
  const opened = written();
  const padded = boxes.map((box) => box.style.paddingBottom);
  const listBottom = scroller.getBoundingClientRect().bottom;
  const { top: boxTop, bottom: boxBottom } = (editor ?? scroller).getBoundingClientRect();
  field.blur();
  window.keyboardListeners.keyboardWillHide();
  await pause(600);
  return { start, opened, scrolls, padded, listBottom, boxTop, boxBottom, closedPadding: boxes.map((box) => box.style.paddingBottom).join('') };
})()`);

for (const [what, page, visibleBottom, landedPadding = ''] of [
  ['a field on a page shorter than the screen', { above: 500, below: 0 }, KEYBOARD_TOP - GAP, `${GAP}px`],
  ['a field on a page as tall as the screen', { above: 600, below: 64 }, KEYBOARD_TOP - GAP],
  ['a field in the middle of a long page', { above: 560, below: 2000 }, KEYBOARD_TOP - GAP],
  ['a field in a long list above a footer', { above: 500, below: 1000, drawer: true }, KEYBOARD_TOP - FOOTER - FADE],
  ['a field at the end of a short list above a footer', { above: 400, below: 0, drawer: true }, KEYBOARD_TOP - FOOTER],
  ['a line in a box of fixed height that the keyboard cuts', { above: 100, below: 1000, editor: 400, line: 12 }, KEYBOARD_TOP - GAP],
  ['a line in a box of fixed height at the end of the page', { above: 260, below: 0, editor: 340, line: 9 }, KEYBOARD_TOP - GAP],
  ['a line in a low box behind the keyboard', { above: 500, below: 1000, editor: 90, line: 1 }, KEYBOARD_TOP - GAP],
  ['a field in a dialog, looked at only after the keyboard has landed,', { above: 500, below: 1000, drawer: true, dialog: true }, KEYBOARD_TOP - FOOTER - FADE],
  ['a field taller than the room above a footer', { above: 100, below: 1000, height: 340, drawer: true }, KEYBOARD_TOP - GAP],
  ['a field on a short page in a card that keeps its height', { above: 500, below: 0, card: 700, listEnds: KEYBOARD_TOP / 2 + 350 }, KEYBOARD_TOP - GAP, '130px'],
  ['a field in the iPad sidebar, which stays behind the keyboard on a narrow screen,', { above: 500, below: 1000, drawer: true, sidebar: true, listEnds: HEIGHT - 16 - FOOTER }, KEYBOARD_TOP - GAP],
]) {
  test(`${what} scrolls once into the part that stays visible`, options, async () => {
    const { start, opened, scrolls, listBottom, boxTop, boxBottom, padded, closedPadding } = await typeInto(page);
    assert.ok(start.bottom > KEYBOARD_TOP, `it starts at ${start.bottom}px`);
    assert.ok(Math.abs(opened.bottom - visibleBottom) <= 1, `it ends at ${opened.bottom}px instead of ${visibleBottom}px`);
    assert.deepEqual(scrolls.map(({ scrolled }) => scrolled), ['page']);
    if (page.editor) assert.ok(opened.top >= boxTop && opened.bottom <= boxBottom, `it lies at ${opened.top}px to ${opened.bottom}px, its box at ${boxTop}px to ${boxBottom}px`);
    assert.ok(scrolls[0].room >= scrolls[0].asked - 1, JSON.stringify(scrolls));
    assert.equal(listBottom, page.listEnds ?? KEYBOARD_TOP - (page.drawer ? FOOTER : 0));
    assert.equal(padded.join(''), landedPadding);
    assert.equal(closedPadding, '');
  });
}

for (const [what, page] of [
  ['a field on a page', { above: 100, below: 2000 }],
  ['a field right above the keyboard', { above: 324, below: 2000 }],
  ['a field in a list above a footer', { above: 200, below: 1000, drawer: true }],
  ['a field at the end of a list that needs no scrolling above a footer', { above: 260, below: 0, drawer: true }],
  ['a line in a box of fixed height that the keyboard cuts', { above: 100, below: 1000, editor: 400, line: 5 }],
  ['a line in a box of fixed height above the keyboard', { above: 100, below: 1000, editor: 240, line: 7 }],
]) {
  test(`${what} that the keyboard leaves visible stays where it is`, options, async () => {
    const { start, opened, scrolls, padded } = await typeInto(page);
    assert.deepEqual(opened, start);
    assert.deepEqual(scrolls, []);
    assert.equal(padded.join(''), '');
  });
}
