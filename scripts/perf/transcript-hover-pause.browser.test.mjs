import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

const TOKENS = 20_000;

/** A transcript whose one reply holds a long highlighted code block, and a button floating over the scroller. */
async function createTranscriptFixture() {
  const fixture = createFixtureDir('transcript-hover-pause');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { useScrollHoverPause } from '@/hooks/useScrollHoverPause';
    import '@/index.css';

    const lines = Array.from({ length: ${TOKENS / 10} }, (_, line) => line);
    const Transcript = () => {
      const [scroller, setScroller] = React.useState(null);
      useScrollHoverPause(scroller);
      return (
        <div style={{ position: 'relative', height: 400 }}>
          <div ref={setScroller} id="scroller" style={{ height: 400, overflowY: 'auto', position: 'relative', zIndex: 0 }}>
            <div className="oc-transcript-content">
              <div className="oc-transcript-row group" data-sticky-row="" style={{ height: 40 }}><button id="sticky" style={{ height: 40, width: 300 }}>Prompt</button></div>
              <div className="oc-transcript-row group">
                {lines.map((line) => <div key={line} className="line">{Array.from({ length: 9 }, (_, token) => <span key={token}>token </span>)}</div>)}
              </div>
            </div>
          </div>
          <button id="floating" style={{ position: 'absolute', bottom: 10, left: 10, zIndex: 10 }}>Latest</button>
        </div>
      );
    };
    flushSync(() => createRoot(document.getElementById('root')).render(<Transcript />));
    window.fixtureReady = true;
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

test('a wheel over a long reply keeps hover still without restyling the reply', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  const fixture = await createTranscriptFixture();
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
    await client.send('Page.navigate', { url: fixture.url });
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !(await evaluate('window.fixtureReady === true'))) await wait(50);

    const events = [];
    client.on('Tracing.dataCollected', ({ value }) => events.push(...value));
    const complete = new Promise((resolve) => { client.on('Tracing.tracingComplete', resolve); });
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 300 });
    await wait(200);
    await client.send('Tracing.start', { transferMode: 'ReportEvents', categories: 'devtools.timeline,blink.debug' });
    await client.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 100, y: 300, deltaX: 0, deltaY: 240 });
    const paused = await evaluate(`new Promise((resolve) => {
      const scroller = document.getElementById('scroller');
      const end = performance.now() + 5000;
      const check = () => {
        if (scroller.hasAttribute('data-scroll-paused') && scroller.scrollTop > 0) {
          const hit = (x, y) => document.elementFromPoint(x, y);
          resolve({ line: Boolean(hit(100, 300)?.closest('.line')), sticky: hit(20, 20)?.id === 'sticky', floating: hit(20, 380)?.id });
        } else if (performance.now() > end) resolve(null);
        else requestAnimationFrame(check);
      };
      check();
    })`);
    await wait(600);
    const resumed = await evaluate(`({ paused: document.getElementById('scroller').hasAttribute('data-scroll-paused'), line: Boolean(document.elementFromPoint(100, 300)?.closest('.line')) })`);
    await client.send('Tracing.end');
    await complete;
    const updates = events.filter((event) => event.name === 'UpdateLayoutTree');
    const restyled = Math.max(0, ...updates.map((event) => event.args.elementCount ?? 0));

    assert.deepEqual(paused, { line: false, sticky: false, floating: 'floating' }, 'the pause takes the pointer from the transcript only');
    assert.deepEqual(resumed, { paused: false, line: true });
    assert.ok(updates.length > 0, 'the trace holds style updates');
    assert.ok(restyled < TOKENS / 10, `one style update covered ${restyled} elements`);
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
