import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { resolveChrome, resolveProfileDir } from '../../../../../../../scripts/perf/cdp.mjs';
import { createFixtureDir, serveFixture } from '../../../../../../../scripts/perf/fixture-page.mjs';

test('superscripts and subscripts of a file preview keep the size of its text at any interface font size', {
  skip: !process.env.OPENCHAMBER_TEST_CHROME && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression',
  timeout: 120_000,
}, async () => {
  const root = createFixtureDir('preview-scripts');
  const chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
  writeFileSync(path.join(root, 'index.html'), '<!doctype html><div id="root"></div><script>window.onerror = message => { document.title = message }</script><script type="module" src="/fixture.tsx"></script>');
  writeFileSync(path.join(root, 'fixture.tsx'), `
    import React from 'react';
    import { flushSync } from 'react-dom';
    import { createRoot } from 'react-dom/client';
    import { ChildStoreManager } from '@/sync/child-store';
    import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
    import { I18nProvider } from '@/lib/i18n';
    import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
    import '@/index.css';

    const content = '# Area in m<sup>2</sup>\\n\\nWater is H<sub>2</sub>O and x<sup>2</sup>, with a note[^1].\\n\\n[^1]: The note.';
    const runtime = { childStores: new ChildStoreManager(), currentDirectory: { get: () => '', subscribe: () => () => {} } };
    const text = editorFontSize => <div style={{ '--text-markdown': editorFontSize + 2 + 'px' }}>
      <SimpleMarkdownRenderer content={content} className="typography-markdown-body" allowRawHtml enableFileReferences={false} />
    </div>;
    flushSync(() => createRoot(document.getElementById('root')).render(<SyncRuntimeContext.Provider value={runtime}><I18nProvider>
      <div className="oc-file-preview" data-size="14">{text(12)}</div>
      <div className="oc-file-preview" data-size="20">{text(18)}</div>
      <div data-chat>{text(12)}</div>
    </I18nProvider></SyncRuntimeContext.Provider>));
    const sizes = selector => [...document.querySelectorAll(selector + ' :is(sup, sub)')].map(node => getComputedStyle(node).fontSize);
    const wait = setInterval(() => {
      if (document.querySelectorAll('sup, sub').length !== 12) return;
      clearInterval(wait);
      document.title = JSON.stringify([100, 150].map(scale => {
        document.documentElement.style.fontSize = scale + '%';
        return [sizes('[data-size="14"]'), sizes('[data-size="20"]'), sizes('[data-chat]')];
      }));
    }, 20);
  `);
  const fixture = await serveFixture({ root });
  const profile = resolveProfileDir(null, 'preview-scripts');
  try {
    const { stdout, stderr } = await promisify(execFile)(chrome, [
      '--headless', '--disable-features=MacAppCodeSignClone', '--no-sandbox', '--disable-dev-shm-usage',
      '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--password-store=basic',
      `--user-data-dir=${profile.dir}`, '--virtual-time-budget=10000', '--dump-dom', fixture.url,
    ], { timeout: 60_000 });
    const title = /<title>(.*?)<\/title>/.exec(stdout)?.[1];
    assert.ok(title?.startsWith('['), title || stderr);
    const four = size => Array(4).fill(size);
    assert.deepEqual(JSON.parse(title), [
      [four('14px'), four('20px'), four('14px')],
      [four('14px'), four('20px'), four('21px')],
    ]);
  } finally {
    profile.removeAfter();
    await fixture.close();
  }
});
