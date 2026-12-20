import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

const VIEWPORT = { width: 1407, height: 900 };
const SCREENSHOT_DIR = process.env.OPENCHAMBER_TEST_SCREENSHOT_DIR;

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}

async function createImagePreviewFixture() {
  const fixture = createFixtureDir('chat-image-preview');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import ToolOutputDialog from '@/components/chat/message/ToolOutputDialog';
    import { I18nContext } from '@/lib/i18n/react-context';
    import { dict } from '@/lib/i18n/messages/en';
    import '@/index.css';

    const root = createRoot(document.getElementById('root'));
    const i18n = {
      locale: 'en', direction: 'ltr', locales: ['en'], setLocale() {}, label: locale => locale,
      t: (key, params) => {
        if (key === 'chat.image.download') return 'Download image';
        const value = dict[key];
        if (!value) return key;
        return params ? value.replace(/\\{(\\w+)\\}/g, (match, name) => String(params[name] ?? match)) : value;
      },
    };
    const canvas = document.createElement('canvas');
    function imageDataUrl(width, height, label) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = '#2563eb';
      context.fillRect(0, 0, width, height);
      context.fillStyle = '#ffffff';
      context.font = Math.max(8, Math.round(height * 0.45)) + 'px sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(label, width / 2, height / 2);
      return canvas.toDataURL('image/png');
    }
    let revision = 0;
    function ImagePreview({ width, height, filename, label }) {
      const [open, setOpen] = React.useState(true);
      const popup = React.useMemo(() => ({
        open,
        title: filename,
        content: '',
        image: { url: imageDataUrl(width, height, label), filename, mimeType: 'image/png' },
      }), [open, width, height, filename, label]);
      return (
        <I18nContext.Provider value={i18n}>
          <ToolOutputDialog popup={popup} onOpenChange={setOpen} isMobile={false} />
        </I18nContext.Provider>
      );
    }
    window.renderImagePreview = (width, height, filename, label) => {
      flushSync(() => root.render(
        <ImagePreview key={++revision} width={width} height={height} filename={filename} label={label} />,
      ));
    };
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

async function assertNaturalImagePreview(client, url) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const until = async (expression) => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await wait(25);
    }
    assert.fail(`Timed out waiting for ${expression}`);
  };
  const settle = () => evaluate(`new Promise(resolve => {
    let frames = 0;
    const check = () => ++frames === 5 ? resolve() : requestAnimationFrame(check);
    requestAnimationFrame(check);
  })`);
  const click = async (x, y) => {
    await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };

  const capture = async (name) => {
    if (!SCREENSHOT_DIR) return;
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const shot = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(path.join(SCREENSHOT_DIR, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };

  const measure = () => evaluate(`(() => {
    const img = document.querySelector('body img');
    const column = img?.closest('.flex-col');
    const header = column?.firstElementChild;
    const title = header?.querySelector('[title]');
    const buttons = [...(header?.querySelectorAll('button') ?? [])];
    const box = element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    return {
      naturalWidth: img?.naturalWidth ?? 0,
      naturalHeight: img?.naturalHeight ?? 0,
      image: img ? box(img) : null,
      column: column ? box(column) : null,
      header: header ? box(header) : null,
      title: title ? box(title) : null,
      buttons: buttons.map(box),
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      pageOverflows: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);

  await client.send('Page.enable');
  await client.send('Emulation.setDeviceMetricsOverride', { width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false });
  await client.send('Page.navigate', { url });
  await until(`location.href === ${JSON.stringify(url)} && typeof window.renderImagePreview === "function"`);

  const previews = [];
  for (const image of [
    { width: 64, height: 64, filename: 'preview-64.png', label: '64', screenshot: 'chat-image-preview-64x64' },
    { width: 88, height: 24, filename: 'build-passing.png', label: 'build: passing', screenshot: 'chat-image-preview-badge-88x24' },
    { width: 2000, height: 1000, filename: 'large.png', label: '2000x1000' },
  ]) {
    await evaluate(`window.renderImagePreview(${image.width}, ${image.height}, ${JSON.stringify(image.filename)}, ${JSON.stringify(image.label)})`);
    await until(`(() => {
      const img = document.querySelector('body img');
      return !!img && img.complete && img.naturalWidth === ${image.width} && img.naturalHeight === ${image.height};
    })()`);
    await settle();
    const metrics = await measure();
    if (image.screenshot) await capture(image.screenshot);
    previews.push({ image, metrics });

    if (image.screenshot === 'chat-image-preview-64x64') {
      await click(metrics.image.left + metrics.image.width / 2, metrics.image.top + metrics.image.height / 2);
      await wait(250);
      assert.equal(await evaluate('!!document.querySelector("body img")'), true, 'clicking the picture keeps the viewer open');
      await click(metrics.column.left + 8, metrics.image.top + metrics.image.height / 2);
      await until('!document.querySelector("body img")');
    }
  }

  for (const { image, metrics } of previews) {
    console.log(`${image.filename} at ${VIEWPORT.width}x${VIEWPORT.height}: picture ${metrics.image.width}x${metrics.image.height}, column ${metrics.column.width}px, title ${metrics.title.width}px, header ${metrics.header.height}px, buttons ${metrics.buttons.map((button) => `${button.width}x${button.height}`).join(' ')}`);
  }

  // Every picture is measured and captured before the assertions, so one
  // regression does not hide the state of the other preview.
  for (const { image, metrics } of previews) {
    assert.equal(metrics.naturalWidth, image.width, `${image.filename}: natural width`);
    assert.equal(metrics.naturalHeight, image.height, `${image.filename}: natural height`);
    assert.ok(metrics.image.width <= image.width + 0.5, `${image.filename}: the picture must not be upscaled, ${JSON.stringify(metrics.image)}`);
    assert.ok(metrics.image.height <= image.height + 0.5, `${image.filename}: the picture must not be upscaled, ${JSON.stringify(metrics.image)}`);
    if (image.width > metrics.column.width) {
      assert.ok(metrics.image.width <= 1055.5 && metrics.image.height <= 675.5, `${image.filename}: a large picture still fits the window, ${JSON.stringify(metrics.image)}`);
      assert.ok(metrics.image.width >= 1054.5, `${image.filename}: a wide picture fills the window width, ${JSON.stringify(metrics.image)}`);
    } else {
      assert.ok(metrics.image.width >= image.width - 0.5, `${image.filename}: the picture keeps its natural width, ${JSON.stringify(metrics.image)}`);
      assert.ok(metrics.image.height >= image.height - 0.5, `${image.filename}: the picture keeps its natural height, ${JSON.stringify(metrics.image)}`);
    }

    assert.ok(metrics.column.width >= 240, `${image.filename}: the image column keeps room for its header, ${JSON.stringify(metrics.column)}`);
    assert.ok(metrics.title.width >= 80, `${image.filename}: the title keeps readable room, ${JSON.stringify(metrics.title)}`);
    assert.equal(metrics.buttons.length, 7, `${image.filename}: zoom out, the percent, zoom in, Fit, annotate, download and close stay in the header`);
    for (const button of metrics.buttons) {
      assert.ok(button.width >= 20 && button.height >= 20, `${image.filename}: a header button is clipped, ${JSON.stringify(button)}`);
      assert.ok(button.left >= metrics.column.left - 0.5 && button.right <= metrics.column.right + 0.5, `${image.filename}: a header button overflows the column, ${JSON.stringify(button)}`);
      assert.ok(button.top >= metrics.header.top - 0.5 && button.bottom <= metrics.header.bottom + 0.5, `${image.filename}: a header button overflows the header row`);
    }
    assert.ok(metrics.title.right <= metrics.buttons[0].left + 0.5, `${image.filename}: the title overlaps the header buttons`);
    assert.ok(metrics.image.left >= metrics.column.left - 0.5 && metrics.image.right <= metrics.column.right + 0.5, `${image.filename}: the picture overflows its column, ${JSON.stringify(metrics)}`);
    assert.ok(metrics.column.right <= metrics.viewportWidth && metrics.column.bottom <= metrics.viewportHeight, `${image.filename}: the viewer leaves the window, ${JSON.stringify(metrics.column)}`);
    assert.equal(metrics.pageOverflows, false, `${image.filename}: the viewer scrolls the page sideways`);
  }
}

test('a small image preview keeps its natural size and a usable header', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  const fixture = await createImagePreviewFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await assertNaturalImagePreview(client, fixture.url);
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
