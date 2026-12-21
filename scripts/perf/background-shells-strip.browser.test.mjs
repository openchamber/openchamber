import assert from 'node:assert/strict';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

// happy-dom has no layout, so it cannot tell where a scroller stands or whether the composer still fits.
test('background commands strip', { skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000 }, async (t) => {
  const fixture = createFixtureDir('background-shells-strip');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><body style="margin:0"><div id="chat" style="height:100dvh;display:flex;flex-direction:column"><div style="flex:1;min-height:0"></div><div id="host"></div><div id="composer" style="height:96px;flex:none"></div></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { BackgroundShellsStrip } from '@/components/chat/BackgroundShellsStrip';
    import { applyBackgroundShellEvents, resetBackgroundShells } from '@/sync/background-shells';
    import { opencodeClient } from '@/lib/opencode/client';
    import { I18nContext } from '@/lib/i18n/react-context';
    import { dict } from '@/lib/i18n/messages/en';
    import '@/index.css';

    const i18n = { locale: 'en', direction: 'ltr', locales: ['en'], setLocale() {}, label: locale => locale, t: (key, values = {}) => Object.entries(values).reduce((text, [name, value]) => text.replaceAll('{' + name + '}', String(value)), dict[key]) };
    const outputs = new Map();
    opencodeClient.readShellOutput = async (id, _directory, cursor = 0) => {
      const text = outputs.get(id) ?? '';
      return { output: text.slice(cursor), cursor: text.length, skipped: false };
    };
    const append = (id, from, count) => outputs.set(id, (outputs.get(id) ?? '') + Array.from({ length: count }, (_, i) => 'line ' + (from + i) + '\\n').join(''));
    const root = createRoot(document.getElementById('host'));
    let revision = 0;
    const show = (shells) => {
      resetBackgroundShells();
      outputs.clear();
      for (const { id } of shells) append(id, 1, 200);
      applyBackgroundShellEvents('/repo', shells.flatMap(({ id, command, description }) => [
        { type: 'message.tool.transition', properties: { sessionID: 'ses_root', messageID: 'msg_1', partID: 'call_' + id, transition: { kind: 'called', input: { command, description }, executed: true, start: 1 } } },
        { type: 'shell.started', properties: { shell: { id, sessionID: 'ses_root', command, file: '', startedAt: Date.now(), callID: 'call_' + id } } },
        { type: 'message.tool.transition', properties: { sessionID: 'ses_root', messageID: 'msg_1', partID: 'call_' + id, transition: { kind: 'success', output: '', metadata: { status: 'running', shellID: id }, executed: true, end: 1 } } },
      ]));
      flushSync(() => root.render(<I18nContext.Provider value={i18n}><BackgroundShellsStrip key={++revision} sessionId="ses_root" directory="/repo" /></I18nContext.Provider>));
    };
    Object.assign(window, { strip: { show, append } });
  `);

  const server = await serveFixture({ root: fixture });
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Page.bringToFront');
    const resize = async (width, height) => {
      await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      // The app marks phones on the root element, and its phone stylesheet sets row heights and overflow.
      await client.send('Runtime.evaluate', { expression: `document.documentElement.classList.toggle('mobile-pointer', ${width < 640})` });
    };
    await resize(900, 900);
    await client.send('Page.navigate', { url: server.url });

    const evaluate = async (expression) => {
      const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, { timeoutMs: 30_000 });
      assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
      return result.result.value;
    };
    const until = (condition, what) => evaluate(`new Promise((resolve, reject) => {
      const deadline = performance.now() + 15_000;
      const check = () => {
        if (${condition}) requestAnimationFrame(() => requestAnimationFrame(resolve));
        else if (performance.now() > deadline) reject(new Error(${JSON.stringify(`Timed out: ${what}`)}));
        else requestAnimationFrame(check);
      };
      check();
    })`);
    const OUTPUT = `document.querySelector('#host .tool-output-surface')`;
    const place = () => evaluate(`(() => { const e = ${OUTPUT}; return { top: e.scrollTop, left: e.scrollHeight - e.clientHeight - e.scrollTop, tall: e.scrollHeight > e.clientHeight * 2 } })()`);
    const show = (shells) => evaluate(`window.strip.show(${JSON.stringify(shells)})`);
    const wheel = async (deltaY) => {
      const point = await evaluate(`(() => { const r = ${OUTPUT}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`);
      await client.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY });
    };
    await until('window.strip', 'the fixture loads');

    await t.test('output opens at its newest line, follows it, and holds still for a reader who scrolled up', async () => {
      await show([{ id: 'sh_dev', command: 'bun run dev', description: 'Start the dev server' }]);
      await evaluate(`document.querySelector('#host button[aria-expanded]').click()`);
      await until(`${OUTPUT}?.textContent.includes('line 200')`, 'the output shows');
      const opened = await place();
      assert.equal(opened.tall, true, 'the output must be longer than its viewport');
      assert.ok(opened.left <= 2, `opened ${opened.left} px above the newest line`);

      await evaluate(`window.strip.append('sh_dev', 201, 40)`);
      await until(`${OUTPUT}.textContent.includes('line 240')`, 'the appended lines show');
      const followed = await place();
      assert.ok(followed.top > opened.top, 'the view must move with the new lines');
      assert.ok(followed.left <= 2, `stopped ${followed.left} px above the newest line`);

      await wheel(-600);
      await until(`${OUTPUT}.scrollTop < ${followed.top - 300}`, 'the reader scrolls up');
      await wait(300);
      const reading = await place();
      await evaluate(`window.strip.append('sh_dev', 241, 40)`);
      await until(`${OUTPUT}.textContent.includes('line 280')`, 'more lines show');
      assert.equal((await place()).top, reading.top, 'older lines must stay where the reader left them');

      await wheel(100_000);
      await until(`${OUTPUT}.scrollHeight - ${OUTPUT}.clientHeight - ${OUTPUT}.scrollTop <= 2`, 'the reader returns to the end');
      await evaluate(`window.strip.append('sh_dev', 281, 40)`);
      await until(`${OUTPUT}.textContent.includes('line 320')`, 'the last lines show');
      assert.ok((await place()).left <= 2, 'back at the end, the view must follow again');
    });

    const longCommand = Array.from({ length: 60 }, (_, i) => `echo step-${i}`).join(' && \\\n');
    for (const [width, height] of [[900, 420], [390, 520]]) {
      await t.test(`busy rows leave the composer usable at ${width}x${height}`, async () => {
        await resize(width, height);
        await show(Array.from({ length: 5 }, (_, i) => ({ id: `sh_${i}`, command: longCommand, description: i % 2 ? `Run job ${i}` : undefined })));
        await evaluate(`document.querySelector('#host button[aria-expanded]').click()`);
        await until(`document.querySelectorAll('#host button[aria-expanded]').length === 6`, 'the list opens');
        await evaluate(`[...document.querySelectorAll('#host button[aria-expanded]')].slice(1).forEach((row) => row.click())`);
        await until(`document.querySelectorAll('#host .tool-output-surface').length === 5`, 'every output shows');
        const layout = await evaluate(`(() => {
          const composer = document.getElementById('composer').getBoundingClientRect();
          const host = document.getElementById('host').getBoundingClientRect();
          return { composerBottom: composer.bottom, composerHeight: composer.height, stripTop: host.top, sideways: document.documentElement.scrollWidth - innerWidth };
        })()`);
        assert.equal(layout.composerHeight, 96);
        assert.ok(layout.composerBottom <= height, `the composer ends at ${layout.composerBottom}`);
        assert.ok(layout.stripTop > height * 0.2, `the strip covers the chat from ${layout.stripTop}`);
        assert.ok(layout.sideways <= 0, 'the strip must not widen the page');
        const reachable = await evaluate(`[...document.querySelectorAll('#host button')].filter((b) => b.textContent === 'Stop' || b.hasAttribute('aria-expanded')).map((button) => {
          button.scrollIntoView({ block: 'nearest' });
          const r = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(8, r.height / 2)));
        })`);
        assert.equal(reachable.length, 11);
        assert.ok(reachable.every(Boolean), `every row and Stop must be reachable: ${reachable}`);
      });
    }

    await t.test('a command without room beside its description leaves whole, and the open row shows the description in full', async () => {
      const description = 'Start the local preview server and watch every package for changes';
      const read = `(() => {
        const row = document.querySelector('#host button[aria-expanded]');
        const title = row.querySelector('[dir="auto"]'), command = row.querySelector('[dir="ltr"]');
        const label = title.parentElement.getBoundingClientRect();
        const box = command?.getBoundingClientRect();
        return { titleCut: title.scrollWidth > title.clientWidth, commandWidth: box && box.top < label.bottom - 1 ? box.width : 0 };
      })()`;
      await resize(900, 900);
      await show([{ id: 'sh_preview', command: 'bun run preview --watch', description }]);
      const wide = await evaluate(read);
      assert.equal(wide.titleCut, false);
      assert.ok(wide.commandWidth >= 96, `the command has ${wide.commandWidth} px`);

      await resize(390, 844);
      assert.deepEqual(await evaluate(read), { titleCut: true, commandWidth: 0 });
      await evaluate(`document.querySelector('#host button[aria-expanded]').click()`);
      await until(`${OUTPUT}`, 'the output shows');
      assert.equal((await evaluate(read)).titleCut, false);
      const overlap = await evaluate(`document.querySelector('#host [dir="auto"]').getBoundingClientRect().bottom - document.querySelector('#host pre').getBoundingClientRect().top`);
      assert.ok(overlap <= 0, `the description covers ${overlap} px of the command`);
    });
  } finally {
    const within = (promise, milliseconds) => Promise.race([promise, wait(milliseconds)]);
    client?.close();
    if (browser && browser.exitCode === null) {
      const exited = once(browser, 'exit');
      browser.kill('SIGTERM');
      await within(exited, 3_000);
      if (browser.exitCode === null) browser.kill('SIGKILL');
    }
    await within(server.close(), 3_000);
    rmSync(fixture, { recursive: true, force: true });
  }
});
