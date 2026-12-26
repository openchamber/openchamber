import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

/** A frame from another origin that reports its own state, in the slot of a file editor beside a message box. */
async function createEditorFixture() {
  const fixture = createFixtureDir('kept-file-editor');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { FileEditorSlotPane } from '@/components/layout/FileEditorSlotPane';
    import '@/index.css';

    const Panel = () => {
      const [state, setState] = React.useState({ shown: true, pane: true });
      window.show = (next) => flushSync(() => setState(next));
      return (
        <>
          <textarea id="box" />
          <div className={state.pane ? 'relative' : 'hidden'} style={{ width: 600, height: 400 }}>
            <FileEditorSlotPane shown={state.shown} interactive>
              <iframe src={'http://localhost:' + location.port + '/frame.html'} style={{ width: '100%', height: '100%', border: 0 }} />
            </FileEditorSlotPane>
          </div>
        </>
      );
    };
    window.tell = (message) => new Promise((resolve) => {
      window.addEventListener('message', (event) => setTimeout(() => resolve(event.data), 100), { once: true });
      document.querySelector('iframe').contentWindow.postMessage(message, '*');
    });
    flushSync(() => createRoot(document.getElementById('root')).render(<Panel />));
  `);
  const served = await serveFixture({ root: fixture });
  writeFileSync(path.join(fixture, 'dist', 'frame.html'), `<!doctype html><body><input id="field"><div id="canvas" style="width:3000px;height:3000px"></div><script>
    const load = Math.random();
    addEventListener('message', ({ data, source }) => {
      if (data === 'edit') { canvas.style.zoom = 1.5; scrollTo(300, 700); }
      if (data === 'focus') field.focus({ preventScroll: true });
      source.postMessage({ load, zoom: canvas.style.zoom, x: scrollX, y: scrollY, text: field.value }, '*');
    });
  </script></body>`);
  return { fixture, ...served };
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

test('a hidden file editor keeps its frame as it was and gives the keyboard back', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  const fixture = await createEditorFixture();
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
    const tell = (message) => evaluate(`window.tell('${message}')`);
    const type = async (key) => {
      await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key });
      await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key });
      await wait(100);
    };
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !(await evaluate('typeof window.tell === "function"'))) await wait(50);
    await wait(500);

    await tell('focus');
    await type('a');
    await tell('edit');
    const left = await tell('state');
    assert.deepEqual({ ...left, load: 0 }, { load: 0, zoom: '1.5', x: 300, y: 700, text: 'a' });

    // The next chat has a file of its own: the pane stays, the editor hides while its frame holds the keyboard.
    await evaluate('window.show({ shown: false, pane: true })');
    await type('b');
    assert.deepEqual(await tell('state'), left);

    // The frame asks for focus by itself while the user types a message.
    await evaluate('document.getElementById("box").focus()');
    await tell('focus');
    await type('c');
    assert.deepEqual(await tell('state'), left);
    assert.equal(await evaluate('document.getElementById("box").value'), 'c');

    // A chat without files hides the whole pane.
    await evaluate('window.show({ shown: false, pane: false })');
    await wait(200);
    await evaluate('window.show({ shown: true, pane: true })');
    await wait(200);
    assert.deepEqual(await tell('state'), left);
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
