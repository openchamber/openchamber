import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

/** One of each chat text in a chat column, and a Markdown preview beside it. */
async function createLineHeightFixture() {
  const fixture = createFixtureDir('chat-line-height');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { CSSVariableGenerator } from '@/lib/theme/cssGenerator';
    import { themes } from '@/lib/theme/themes';
    import { getChatLineHeightStyle } from '@/lib/typography';
    import '@/index.css';

    const variables = document.createElement('style');
    variables.textContent = ':root {' + new CSSVariableGenerator().generate(themes[0]) + '}';
    document.head.append(variables);

    const root = createRoot(document.getElementById('root'));
    const prompt = 'break-words font-sans typography-markdown-body';
    window.renderLineHeight = (percent) => {
      const style = getChatLineHeightStyle(percent);
      flushSync(() => root.render(<>
        <div data-chat-line-height={style ? percent : undefined} style={style}>
          <div data-user-message-bubble="">
            <div id="plain-prompt" data-user-text-part="plain" className={prompt + ' whitespace-pre-wrap'}>Prompt</div>
            <div data-user-text-part="markdown" className={prompt}>
              <div className="markdown-content leading-relaxed"><p id="markdown-prompt">Prompt</p></div>
            </div>
          </div>
          <div className="message-content-text leading-relaxed">
            <div className="markdown-content leading-relaxed"><p id="reply">Reply</p></div>
          </div>
          <div id="tool-prose" className="tool-prose-text">Subagent prompt</div>
        </div>
        <div className="markdown-content typography-markdown-body leading-relaxed"><p id="preview">Preview</p></div>
      </>));
    };
    window.dropRoundSupport = () => {
      const strip = (container) => {
        for (let index = container.cssRules.length - 1; index >= 0; index -= 1) {
          const rule = container.cssRules[index];
          if (rule instanceof CSSSupportsRule && rule.conditionText.includes('round(')) container.deleteRule(index);
          else if (rule instanceof CSSGroupingRule) strip(rule);
        }
      };
      for (const sheet of document.styleSheets) strip(sheet);
    };
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

test('chat line height keeps the default spacing at 100% and scales only chat text', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  const fixture = await createLineHeightFixture();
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
    const lineHeightsAt = (percent) => evaluate(`(() => {
      window.renderLineHeight(${percent});
      return Object.fromEntries(['plain-prompt', 'markdown-prompt', 'reply', 'tool-prose', 'preview']
        .map((id) => [id, Number.parseFloat(getComputedStyle(document.getElementById(id)).lineHeight)]));
    })()`);

    await client.send('Page.enable');
    await client.send('Page.navigate', { url: fixture.url });
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !(await evaluate('typeof window.renderLineHeight === "function"'))) await wait(50);

    // 14 px prose: a plain prompt has the fixed 1.5rem, Markdown has 1.625em snapped to a pixel.
    const standard = { 'plain-prompt': 24, 'markdown-prompt': 23, reply: 23, 'tool-prose': 20, preview: 23 };
    assert.deepEqual(await lineHeightsAt(100), standard, 'the default keeps every line height');
    assert.deepEqual(await lineHeightsAt(130), { 'plain-prompt': 31, 'markdown-prompt': 30, reply: 30, 'tool-prose': 26, preview: 23 });
    assert.deepEqual(await lineHeightsAt(100), standard, 'Reset restores every line height');

    await evaluate('window.dropRoundSupport()');
    const unrounded = await lineHeightsAt(130);
    const expected = { 'plain-prompt': 31.2, 'markdown-prompt': 29.575, reply: 29.575, 'tool-prose': 26.40625, preview: 23 };
    for (const [id, height] of Object.entries(expected)) {
      assert.ok(Math.abs(unrounded[id] - height) < 0.05, `${id} without round(): ${unrounded[id]}`);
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
