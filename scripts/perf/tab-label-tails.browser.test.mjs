import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// A font the UI already ships, so the glyphs measure the same on every host.
const FONT_FILE = path.join(
  path.dirname(createRequire(path.join(repo, 'packages/ui/package.json')).resolve('pdfjs-dist/package.json')),
  'standard_fonts',
  'LiberationSans-Regular.ttf',
);
const FONT_FAMILY = 'OC Test Liberation Sans';

/**
 * A tab label sits on a 1.2 line and truncates. A font taller than that line
 * (Noto Sans SC, Segoe UI, MiSans) lost the tails of g, p and y, cut flat by
 * the label's own box. This renders the real tab strip with the UI stylesheet
 * and draws its labels at 24px on a line of 0.8, which makes the test font taller than
 * its line the same way, then reads how much of each label's ink falls outside
 * a box that clips it. A long label in a narrow strip must still end in an
 * ellipsis, and the tabs must keep the size they have without the room the
 * fix gives the glyphs.
 */
async function createTabsFixture() {
  const fixture = createFixtureDir('tab-label-tails');
  const publicDir = path.join(fixture, 'public');
  mkdirSync(publicDir);
  copyFileSync(FONT_FILE, path.join(publicDir, path.basename(FONT_FILE)));
  const fontStyle = `<style>@font-face{font-family:"${FONT_FAMILY}";src:url("/${path.basename(FONT_FILE)}") format("truetype")}:root{--font-sans:"${FONT_FAMILY}"}</style>`;
  writeFileSync(path.join(fixture, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8">${fontStyle}</head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>`);
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { SessionTabsStrip } from '@/components/layout/SessionTabsStrip';
    import { SortableTabsStrip } from '@/components/ui/sortable-tabs-strip';
    import { I18nProvider } from '@/lib/i18n';
    import { useSessionUIStore } from '@/sync/session-ui-store';
    import '@/index.css';

    const tabs = ['github.com', 'typography.css', 'fixture-page.mjs'].map((label) => ({ id: label, label }));
    const long = [{ id: 'long', label: 'a-very-long-typography-page-name-that-does-not-fit.mjs' }, { id: 'short', label: 'jpg' }];
    useSessionUIStore.setState({ currentSessionId: 'pending-session' });
    createRoot(document.getElementById('root')).render(
      <I18nProvider>
        <div data-strip="scroll" style={{ height: 40, width: 600 }}><SortableTabsStrip items={tabs} activeId="github.com" onSelect={() => {}} /></div>
        <div data-strip="fit" style={{ height: 40, width: 220 }}><SortableTabsStrip items={long} activeId="long" onSelect={() => {}} layoutMode="fit" /></div>
        <div data-strip="pending" style={{ height: 40, width: 600 }}>
          <SessionTabsStrip renderMenu={() => null}>
            <span data-pending-title className="block">A long session title while the tabs are still loading</span>
          </SessionTabsStrip>
        </div>
      </I18nProvider>,
    );
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

// Pixels of each label's ink cut off by a box that clips it, and every tab's box.
const MEASURE = `document.fonts.ready.then(() => {
  const context = document.createElement('canvas').getContext('2d');
  const labels = [...document.querySelectorAll('[data-strip]:not([data-strip=pending]) [role=tab]')].map((tab) => {
    const label = [...tab.querySelectorAll('span')].find((span) => span.children.length === 0 && span.textContent.trim());
    const style = getComputedStyle(label);
    context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const metrics = context.measureText(label.textContent);
    const range = document.createRange();
    range.selectNodeContents(label);
    const baseline = [...range.getClientRects()].at(-1).bottom - metrics.fontBoundingBoxDescent;
    const inkTop = baseline - metrics.actualBoundingBoxAscent;
    const inkBottom = baseline + metrics.actualBoundingBoxDescent;
    let cut = 0;
    for (let box = label; box !== tab.parentElement; box = box.parentElement) {
      if (getComputedStyle(box).overflowY === 'visible') continue;
      const rect = box.getBoundingClientRect();
      cut = Math.max(cut, inkBottom - rect.bottom, rect.top - inkTop);
    }
    return { text: label.textContent, cut, truncated: label.scrollWidth > label.clientWidth, tab: tab.getBoundingClientRect().toJSON() };
  });
  return labels;
})`;

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

test('tab labels keep the tails of g, p and y in a font taller than their line, still truncate, and keep the tab size', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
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
    await client.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 200, deviceScaleFactor: 2, mobile: false });
    const loaded = client.once('Page.loadEventFired');
    await client.send('Page.navigate', { url: fixture.url });
    await loaded;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && (await evaluate('document.querySelectorAll("[role=tab]").length')) < 6) await wait(50);
    assert.ok(await evaluate(`document.fonts.load('12px "${FONT_FAMILY}"').then((faces) => faces.length > 0)`), 'the test font loads');
    const pending = await evaluate(`(() => {
      const title = document.querySelector('[data-pending-title]');
      const tab = title.closest('[role=tab]');
      const range = document.createRange();
      range.selectNodeContents(title);
      return {
        lines: range.getClientRects().length,
        overflowsTitle: title.scrollWidth > title.clientWidth,
        overflowsTab: tab.scrollWidth > tab.clientWidth,
      };
    })()`);
    assert.deepEqual(pending, { lines: 1, overflowsTitle: true, overflowsTab: false }, 'a long pending title clips on one line');
    await evaluate(`(() => {
      const style = document.createElement('style');
      style.textContent = '[role=tab] span { font-size: 24px !important; line-height: 0.8 !important }';
      document.head.appendChild(style);
    })()`);

    const labels = await evaluate(MEASURE);
    assert.equal(labels.length, 5);
    for (const label of labels) {
      assert.ok(label.cut < 0.3, `"${label.text}" loses ${label.cut}px of its letters`);
    }
    const long = labels.find((label) => label.text.startsWith('a-very-long'));
    assert.ok(long.truncated, 'a long label in a narrow strip is cut with an ellipsis');

    // Without the room around the glyphs the label is plain \`truncate\`; the tabs must not change size or place.
    await evaluate(`(() => {
      const style = document.createElement('style');
      style.textContent = '.oc-truncate { padding-block: 0 !important; margin-block: 0 !important }';
      document.head.appendChild(style);
    })()`);
    const plain = await evaluate(MEASURE);
    assert.deepEqual(labels.map((label) => label.tab), plain.map((label) => label.tab));
    assert.ok(plain.some((label) => label.cut >= 1), `the fixture font is taller than its line, so a plain truncated label is cut: ${JSON.stringify(plain.map((label) => label.cut))}`);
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
});
