import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

/**
 * The phone's top bar is a fixed pixel height while its buttons follow text
 * size, and Settings in a narrow VS Code panel shares its classes without
 * sharing its size. This lays out the real classes, an ordinary Button and the
 * connection log with the UI stylesheet and measures where they end.
 */
async function createHeaderFixture() {
  const fixture = createFixtureDir('mobile-header');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { MobileConnectionDebugPanel } from '@/apps/MobileConnectionDebugPanel';
    import { Button } from '@/components/ui/button';
    import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS } from '@/components/ui/mobileHeader';
    import { I18nProvider } from '@/lib/i18n';
    import '@/index.css';

    createRoot(document.getElementById('root')).render(
      <I18nProvider>
        <div data-screen="shared" style={{ position: 'fixed', inset: 0, paddingTop: 'var(--oc-mobile-header-top)' }}>
          <div className={MOBILE_HEADER_CLASS}>
            <button type="button" data-round className={MOBILE_HEADER_BUTTON_CLASS}>x</button>
            <Button size="sm">Save</Button>
          </div>
        </div>
        <div data-screen="log"><MobileConnectionDebugPanel onClose={() => {}} /></div>
        <div data-header-height style={{ position: 'fixed', top: 0, height: 'var(--oc-header-height)' }} />
      </I18nProvider>,
    );
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

const MEASURE = `(() => {
  const box = (element) => { const { top, bottom, width, height } = element.getBoundingClientRect(); return { top, bottom, width, height }; };
  const screen = (name) => {
    const bar = document.querySelector('[data-screen=' + name + '] .oc-header-row');
    return { bar: box(bar), buttons: [...bar.querySelectorAll('button')].map(box) };
  };
  return {
    shared: screen('shared'),
    log: screen('log'),
    round: box(document.querySelector('[data-round]')),
    headerHeight: box(document.querySelector('[data-header-height]')).height,
  };
})()`;

const PHONE = 'device-mobile mobile-pointer';
const CASES = [
  { name: 'iPhone app', classes: `${PHONE} oc-capacitor-app`, width: 390, inset: 59, top: 51, bar: 44, button: 36 },
  { name: 'iPhone app at 200%', classes: `${PHONE} oc-capacitor-app`, width: 390, inset: 59, scale: 200, top: 51, bar: 44, button: 43 },
  { name: 'wide tablet at 200%', classes: `${PHONE} device-tablet oc-capacitor-app`, width: 1180, inset: 24, scale: 200, top: 24, bar: 44, button: 43 },
  { name: 'Android app', classes: `${PHONE} oc-capacitor-app oc-platform-android`, width: 390, inset: 40, top: 40, bar: 44, button: 36 },
  { name: 'narrow VS Code panel', classes: 'device-desktop desktop-runtime vscode-runtime', width: 480, inset: 0, top: 0, bar: 56, button: 40 },
];

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

test('the top bar keeps one place and size on phones and tablets, holds its buttons at any text size, and stays taller in VS Code', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  const fixture = await createHeaderFixture();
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
    const loaded = client.once('Page.loadEventFired');
    await client.send('Page.navigate', { url: fixture.url });
    await loaded;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && (await evaluate('document.querySelectorAll(".oc-header-row button").length')) < 4) await wait(50);

    for (const { name, classes, width, inset, scale = 100, top, bar, button } of CASES) {
      await client.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
      await client.send('Emulation.setTouchEmulationEnabled', { enabled: classes.includes('mobile-pointer') });
      await client.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset } });
      await evaluate(`document.documentElement.className = ${JSON.stringify(classes)}; document.documentElement.style.fontSize = '${scale}%'; new Promise((done) => setTimeout(done, 400))`);
      const measured = await evaluate(MEASURE);
      for (const screen of ['shared', 'log']) {
        const { bar: row, buttons } = measured[screen];
        assert.deepEqual([row.top, row.height], [top, bar], `${name}: ${screen} bar`);
        assert.equal(buttons.length, 2);
        for (const box of buttons) {
          assert.ok(box.top >= row.top && box.bottom <= row.bottom, `${name}: a ${screen} button leaves the bar: ${JSON.stringify({ row, box })}`);
        }
      }
      assert.deepEqual([measured.round.width, measured.round.height], [button, button], `${name}: round button`);
      assert.equal(measured.headerHeight, top + bar, `${name}: --oc-header-height ends where the bar ends`);
    }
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
