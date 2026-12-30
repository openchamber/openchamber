import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

/** The header tab strip with eight tabs, rendered from the app's own component and CSS. */
async function createTabsFixture() {
  const fixture = createFixtureDir('session-tabs-drag-scroll');
  const publicDir = path.join(fixture, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { SessionTabsStrip } from '@/components/layout/SessionTabsStrip';
    import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
    import { I18nProvider } from '@/lib/i18n';
    import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
    import { useSessionTabsStore } from '@/stores/useSessionTabsStore';
    import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
    import '@/index.css';

    const directory = '/fixture/project';
    const ids = Array.from({ length: 8 }, (_, index) => 'ses_fixture_' + index);
    useGlobalSessionsStore.setState({
      activeSessions: ids.map((id, index) => ({ id, title: 'Session ' + (index + 1), directory })),
      hasLoaded: true,
    });
    useSessionTabsStore.setState({ tabIds: ids, previewTabId: null, scope: 'global', sets: {} });

    createRoot(document.getElementById('root')).render(
      <I18nProvider>
        <ThemeSystemProvider>
          <SyncRuntimeContext.Provider value={{ runtimeKey: 'fixture' }}>
            <div className="app-region-drag" style={{ height: 40, width: 560 }}>
              <SessionTabsStrip renderMenu={() => null}>active session</SessionTabsStrip>
            </div>
          </SyncRuntimeContext.Provider>
        </ThemeSystemProvider>
      </I18nProvider>,
    );
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

async function withFixtureStrip(run) {
  const fixture = await createTabsFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    const evaluate = async (expression) => {
      const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
      return result.result.value;
    };
    await client.send('Page.enable');
    await client.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 300, deviceScaleFactor: 1, mobile: false });
    const loaded = client.once('Page.loadEventFired');
    await client.send('Page.navigate', { url: fixture.url });
    await loaded;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && (await evaluate('document.querySelectorAll(".session-tab-slot").length')) < 8) await wait(50);
    assert.equal(await evaluate('document.querySelectorAll(".session-tab-slot").length'), 8, 'the fixture strip renders its tabs');
    await run({ client, evaluate });
  } finally {
    client?.close();
    if (browser && browser.exitCode === null) {
      const exited = once(browser, 'exit');
      browser.kill('SIGTERM');
      await Promise.race([exited, wait(3_000)]);
      if (browser.exitCode === null) browser.kill('SIGKILL');
    }
    await fixture.close();
  }
}

const browserTest = { skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000 };

/**
 * Dragging a header tab toward an edge auto-scrolls the strip. The dragged tab
 * used to stay inside the scroller, and its own drag translate counted toward
 * the scroller's overflow: every scroll grew the tab's translate, which grew
 * the range that allowed the next scroll. The bar then slid away under the
 * pointer without end and snapped back on release. The strip must stop at the
 * end of its tabs and stay there.
 */
test('the header tab strip stops at the end of its tabs while a tab is dragged', browserTest, () => withFixtureStrip(async ({ client, evaluate }) => {

  const strip = await evaluate(`(() => {
    const scroller = document.querySelector('.session-tabs-scroll');
    const first = scroller.querySelector('.session-tab-slot');
    const view = scroller.getBoundingClientRect();
    const tab = first.getBoundingClientRect();
    return {
      max: scroller.scrollWidth - scroller.clientWidth,
      view: { left: view.left, right: view.right, top: view.top, bottom: view.bottom },
      tab: { left: tab.left, right: tab.right, top: tab.top, bottom: tab.bottom },
    };
  })()`);
  assert.ok(strip.max > 100, `the fixture strip overflows: ${JSON.stringify(strip)}`);

  const dispatch = (type, x, y) => client.send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: 1,
    pointerType: 'mouse',
  });

  const startX = Math.round((strip.tab.left + strip.tab.right) / 2);
  const startY = Math.round((strip.tab.top + strip.tab.bottom) / 2);
  const endX = Math.round(strip.view.right - 8);

  await evaluate(`(() => {
    window.__scrollSamples = [];
    window.__scrollTimer = setInterval(() => {
      const scroller = document.querySelector('.session-tabs-scroll');
      if (scroller) window.__scrollSamples.push(Math.round(scroller.scrollLeft));
    }, 50);
  })()`);
  await dispatch('mousePressed', startX, startY);
  await wait(120);
  for (let step = 1; step <= 24; step += 1) {
    await dispatch('mouseMoved', Math.round(startX + ((endX - startX) * step) / 24), startY);
    await wait(40);
  }
  // Hold at the edge until the strip stops moving, or until a runaway loop has
  // had time to show itself. The pointer stays on the edge the whole time, so
  // a strip that stops is the end of the tabs, not a missed scroll.
  const scrollLeft = () => evaluate(`(() => { const scroller = document.querySelector('.session-tabs-scroll'); return Math.round(scroller.scrollLeft); })()`);
  const holdDeadline = Date.now() + 4_000;
  let held = await scrollLeft();
  let stillSince = Date.now();
  while (Date.now() < holdDeadline) {
    await wait(50);
    const current = await scrollLeft();
    if (current !== held) {
      held = current;
      stillSince = Date.now();
    } else if (Date.now() - stillSince >= 250) {
      break;
    }
  }
  const duringDrag = await evaluate(`({
    samples: window.__scrollSamples.slice(),
    dragging: [...document.querySelectorAll('.session-tab-slot')].some((slot) => slot.style.transform !== ''),
  })`);
  await dispatch('mouseReleased', endX, startY);
  await wait(600);
  const settled = await evaluate(`(() => {
    clearInterval(window.__scrollTimer);
    const scroller = document.querySelector('.session-tabs-scroll');
    const slots = [...scroller.querySelectorAll('.session-tab-slot')];
    const last = slots[slots.length - 1].getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    return {
      scrollLeft: Math.round(scroller.scrollLeft),
      lastRight: Math.round(last.right),
      viewRight: Math.round(view.right),
    };
  })()`);

  assert.ok(duringDrag.dragging, 'the tab drag started');
  assert.ok(duringDrag.samples.length > 10, `the strip was sampled during the drag: ${JSON.stringify(duringDrag.samples)}`);
  const farthest = Math.max(...duringDrag.samples);
  assert.ok(farthest <= strip.max + 1, `the strip scrolled ${farthest}px past a scroll range of ${strip.max}px: ${JSON.stringify(duringDrag.samples)}`);
  assert.ok(Math.abs(settled.scrollLeft - strip.max) <= 1, `the strip stays at its end after the drop: ${settled.scrollLeft} against ${strip.max}`);
  assert.ok(Math.abs(settled.lastRight - settled.viewRight) <= 1, `the scroll range reaches the last tab's edge: ${settled.lastRight} against ${settled.viewRight}`);
}));

/**
 * Electron counts a no-drag element at its full layout box, even where the
 * tab strip clips it. -webkit-app-region is inherited, so any element inside
 * the overflowing strip that is wider than the strip and keeps a no-drag
 * region blocks window dragging over the sidebar's top strip next to it.
 */
test('the overflowing desktop tab strip keeps every no-drag region inside its viewport', browserTest, () => withFixtureStrip(async ({ evaluate }) => {
  const leaks = await evaluate(`(async () => {
    document.documentElement.classList.add('desktop-runtime');
    const scroller = document.querySelector('.session-tabs-scroll');
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const max = scroller.scrollWidth - scroller.clientWidth;
    const found = [];
    for (const scrollLeft of [0, Math.round(max / 2), max]) {
      scroller.scrollLeft = scrollLeft;
      await frame();
      if (!scroller.hasAttribute('data-tabs-overflow')) return 'the fixture strip does not overflow';
      const view = scroller.getBoundingClientRect();
      for (const element of scroller.querySelectorAll('*')) {
        if (getComputedStyle(element).webkitAppRegion !== 'no-drag') continue;
        const box = element.getBoundingClientRect();
        if (box.left < view.left - 0.5 || box.right > view.right + 0.5) {
          found.push(scrollLeft + ': ' + (element.className.baseVal ?? element.className) + ' ' + Math.round(box.left) + '..' + Math.round(box.right) + ' outside ' + Math.round(view.left) + '..' + Math.round(view.right));
        }
      }
    }
    return found;
  })()`);
  assert.deepEqual(leaks, []);
}));

/**
 * macOS keeps a scroll over a window-drag region from reaching the page, so a
 * drag region between two tabs stops the strip scrolling under the pointer.
 */
test('the overflowing desktop tab strip has no window-drag region that would swallow a scroll', browserTest, () => withFixtureStrip(async ({ evaluate }) => {
  const drags = await evaluate(`(async () => {
    document.documentElement.classList.add('desktop-runtime');
    const scroller = document.querySelector('.session-tabs-scroll');
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const max = scroller.scrollWidth - scroller.clientWidth;
    const found = [];
    for (const scrollLeft of [0, Math.round(max / 2), max]) {
      scroller.scrollLeft = scrollLeft;
      await frame();
      if (!scroller.hasAttribute('data-tabs-overflow')) return 'the fixture strip does not overflow';
      for (const element of [scroller, ...scroller.querySelectorAll('*')]) {
        for (const pseudo of [null, '::before', '::after']) {
          if (getComputedStyle(element, pseudo).webkitAppRegion !== 'drag') continue;
          found.push(scrollLeft + ': ' + (element.className.baseVal ?? element.className) + (pseudo ?? ''));
        }
      }
    }
    return found;
  })()`);
  assert.deepEqual(drags, []);
}));
