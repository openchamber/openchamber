import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { resolveChrome, resolveProfileDir } from '../../../../../scripts/perf/cdp.mjs';
import { createFixtureDir, serveFixture } from '../../../../../scripts/perf/fixture-page.mjs';

test('two filename lines and the type row fit beside a compact image on touch and desktop', {
  skip: !process.env.OPENCHAMBER_TEST_CHROME && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression',
  timeout: 120_000,
}, async () => {
  const root = createFixtureDir('attachment-tile');
  const chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
  writeFileSync(path.join(root, 'index.html'), '<!doctype html><div id="root"></div><script>window.onerror = message => { document.title = message }</script><script type="module" src="/fixture.tsx"></script>');
  writeFileSync(path.join(root, 'fixture.tsx'), `
    import React from 'react';
    import { flushSync } from 'react-dom';
    import { createRoot } from 'react-dom/client';
    import { ChildStoreManager } from '@/sync/child-store';
    import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
    import { I18nProvider } from '@/lib/i18n';
    import { TooltipProvider } from '@/components/ui/tooltip';
    import { MessageFilesDisplay } from '@/components/chat/FileAttachment';
    import '@/index.css';

    const files = [
      { type: 'file', id: 'clip', filename: 'screen-20261221-204542-long-filename.mp4', mime: 'video/mp4', url: 'file:///clip.mp4' },
      { type: 'file', id: 'image', filename: 'shot.png', mime: 'image/png', url: 'data:image/png;base64,' },
    ];
    const runtime = { childStores: new ChildStoreManager(), currentDirectory: { get: () => '', subscribe: () => () => {} } };
    flushSync(() => createRoot(document.getElementById('root')).render(
      <SyncRuntimeContext.Provider value={runtime}><I18nProvider><TooltipProvider>
        <MessageFilesDisplay compact files={files} />
      </TooltipProvider></I18nProvider></SyncRuntimeContext.Provider>
    ));
    const [clip, image] = document.querySelectorAll('[data-attachment-tile-part]');
    const [name, type] = clip.children;
    const measurements = [true, false].map(touch => {
      document.documentElement.classList.toggle('mobile-pointer', touch);
      const box = name.getBoundingClientRect();
      const row = type.getBoundingClientRect();
      return {
        lines: box.height / parseFloat(getComputedStyle(name).lineHeight),
        gap: row.top - box.bottom,
        inside: row.bottom <= clip.getBoundingClientRect().bottom,
        aligned: clip.offsetHeight === 64 && clip.offsetHeight === image.offsetHeight,
      };
    });
    document.title = JSON.stringify(measurements);
  `);
  const fixture = await serveFixture({ root });
  const profile = resolveProfileDir(null, 'attachment');
  try {
    const { stdout, stderr } = await promisify(execFile)(chrome, [
      '--headless', '--disable-features=MacAppCodeSignClone', '--no-sandbox', '--disable-dev-shm-usage',
      '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--password-store=basic',
      `--user-data-dir=${profile.dir}`, '--window-size=390,844', '--dump-dom', fixture.url,
    ], { timeout: 30_000 });
    const title = /<title>(.*?)<\/title>/.exec(stdout)?.[1];
    assert.ok(title?.startsWith('['), title || stderr);
    const measurements = JSON.parse(title);
    assert.equal(measurements.length, 2);
    for (const result of measurements) {
      assert.ok(Math.abs(result.lines - 2) < 0.01, title);
      assert.ok(result.gap > 0 && result.inside && result.aligned, title);
    }
  } finally {
    profile.removeAfter();
    await fixture.close();
  }
});
