import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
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

const GALLERY = [
  { width: 2880, height: 1800, filename: 'wide.png' },
  { width: 1440, height: 6000, filename: 'tall.png' },
  { width: 64, height: 64, filename: 'icon.png' },
];

async function createViewerFixture() {
  const fixture = createFixtureDir('chat-image-viewer');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import ToolOutputDialog from '@/components/chat/message/ToolOutputDialog';
    import { I18nProvider } from '@/lib/i18n';
    import '@/index.css';

    const root = createRoot(document.getElementById('root'));
    const canvas = document.createElement('canvas');
    function picture({ width, height, filename }) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = '#f4f4f5';
      context.fillRect(0, 0, width, height);
      context.fillStyle = '#18181b';
      context.font = '11px sans-serif';
      context.textBaseline = 'top';
      for (let y = 4, line = 1; y < height - 12; y += 14, line += 1) {
        context.fillText('L' + line + ' ' + filename + ' left margin  ·  the quick brown fox  ·  right margin', 6, y);
      }
      return canvas.toDataURL('image/png');
    }
    let revision = 0;
    function Viewer({ spec }) {
      const [open, setOpen] = React.useState(true);
      const gallery = React.useMemo(() => spec.images.map((image) => ({ url: picture(image), filename: image.filename, mimeType: 'image/png' })), [spec]);
      const popup = React.useMemo(() => ({
        open, title: gallery[0].filename, content: '',
        image: { ...gallery[0], gallery: gallery.length > 1 ? gallery : undefined, index: 0 },
      }), [open, gallery]);
      return <ToolOutputDialog popup={popup} onOpenChange={(next) => { window.openChanges.push(next); setOpen(next); }} isMobile={spec.isMobile} />;
    }
    window.renderViewer = (spec) => {
      window.openChanges = [];
      flushSync(() => root.render(<I18nProvider><Viewer key={++revision} spec={spec} /></I18nProvider>));
    };
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

function pageTools(client) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const until = async (expression, what = expression) => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await wait(25);
    }
    assert.fail(`Timed out waiting for ${what}`);
  };
  const open = async (url, viewport, spec, before = 'true') => {
    await client.send('Emulation.setTouchEmulationEnabled', viewport.touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await client.send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.mobile ? 2 : 1, mobile: viewport.mobile });
    await client.send('Page.navigate', { url });
    await until('typeof window.renderViewer === "function"', 'the fixture page');
    await evaluate(before);
    await evaluate(`window.renderViewer(${JSON.stringify(spec)})`);
    await shown(spec.images[0].filename);
  };
  const shown = (filename) => until(`(() => {
    const image = [...document.querySelectorAll('[data-image-frame] img')].find((img) => !img.closest('[aria-hidden="true"]'));
    return image?.alt === ${JSON.stringify(filename)} && image.complete && image.naturalWidth > 0
      && getComputedStyle(image).visibility === 'visible' && !!image.parentElement?.style.transform;
  })()`, `${filename} to show`);
  const state = () => evaluate(`(() => {
    const image = [...document.querySelectorAll('[data-image-frame] img')].find((img) => !img.closest('[aria-hidden="true"]'));
    const rect = image?.getBoundingClientRect();
    const frame = document.querySelector('[data-image-frame]')?.getBoundingClientRect();
    const bar = document.querySelector('[data-image-title-row]');
    const current = document.querySelector('[data-image-strip] [aria-current="true"]');
    const percent = [...(bar?.querySelectorAll('button') ?? [])].find((button) => /%$/.test(button.textContent ?? ''));
    return {
      alt: image?.alt ?? null,
      picture: rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
      frame: frame ? { left: frame.left, top: frame.top, width: frame.width, height: frame.height } : null,
      percent: percent?.textContent ?? null,
      barHidden: bar?.inert ?? null,
      currentThumbnail: current?.getAttribute('aria-label') ?? null,
      focusedThumbnail: document.activeElement?.closest('[data-image-strip]') ? document.activeElement.getAttribute('aria-label') : null,
      openChanges: window.openChanges,
    };
  })()`);
  const settle = () => evaluate('new Promise((resolve) => { let frames = 0; const step = () => ++frames === 6 ? resolve(true) : requestAnimationFrame(step); requestAnimationFrame(step); })');
  const key = async (name, { code = name, keyCode = 0, modifiers = 0 } = {}) => {
    await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: name, code, windowsVirtualKeyCode: keyCode, modifiers });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: keyCode, modifiers });
    await settle();
  };
  const mouse = (type, x, y, extra = {}) => client.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
  const click = async (x, y) => {
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
    await settle();
  };
  const touch = (type, points) => client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id], index) => ({ x, y, id: id ?? index })) });
  const swipe = async (from, to) => {
    await touch('touchStart', [from]);
    for (let step = 1; step <= 8; step += 1) {
      await touch('touchMove', [[from[0] + (to[0] - from[0]) * step / 8, from[1] + (to[1] - from[1]) * step / 8]]);
      await wait(16);
    }
    await touch('touchEnd', []);
    await wait(600);
  };
  const tap = async (x, y) => {
    await touch('touchStart', [[x, y]]);
    await touch('touchEnd', []);
  };
  return { evaluate, until, open, shown, state, settle, key, mouse, click, touch, swipe, tap };
}

async function withBrowser(run) {
  const fixture = await createViewerFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await run(pageTools(client), fixture.url);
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

const relative = (point, box) => ({ x: (point.x - box.left) / box.width, y: (point.y - box.top) / box.height });

test('the card zooms with Ctrl + wheel around the pointer, pans and steps with the keyboard, and steps through the strip', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  await withBrowser(async (page, url) => {
    await page.open(url, { width: 1407, height: 900, mobile: false }, { images: GALLERY, isMobile: false });
    const fit = await page.state();
    assert.equal(fit.currentThumbnail, 'wide.png', 'the strip marks the open picture');

    const pointer = { x: fit.picture.left + fit.picture.width * 0.3, y: fit.picture.top + fit.picture.height * 0.4 };
    const before = relative(pointer, fit.picture);
    await page.mouse('mouseMoved', pointer.x, pointer.y, { button: 'none' });
    for (let turn = 0; turn < 4; turn += 1) {
      await page.mouse('mouseWheel', pointer.x, pointer.y, { button: 'none', deltaX: 0, deltaY: -120, modifiers: 2 });
      await wait(30);
    }
    await wait(500);
    const zoomed = await page.state();
    assert.ok(zoomed.picture.width > fit.picture.width * 1.5, `Ctrl + wheel zooms the picture, ${JSON.stringify({ fit: fit.picture, zoomed: zoomed.picture })}`);
    assert.notEqual(zoomed.percent, fit.percent, 'the percent follows the zoom');
    const after = relative(pointer, zoomed.picture);
    assert.ok(Math.abs(after.x - before.x) < 0.03 && Math.abs(after.y - before.y) < 0.03, `the point under the pointer stays under it, ${JSON.stringify({ before, after })}`);
    assert.deepEqual(zoomed.openChanges, [], 'zooming never closes the viewer');

    await page.key('ArrowRight', { keyCode: 39 });
    await wait(300);
    const panned = await page.state();
    assert.equal(panned.alt, 'wide.png', 'an arrow key on a zoomed picture moves it instead of stepping');
    assert.ok(panned.picture.left < zoomed.picture.left, `ArrowRight shows more of the right side, ${JSON.stringify({ zoomed: zoomed.picture, panned: panned.picture })}`);

    await page.key('Escape', { keyCode: 27 });
    await wait(400);
    const refit = await page.state();
    assert.deepEqual(refit.openChanges, [], 'the first Escape on a zoomed picture returns to fit and keeps the viewer');
    assert.ok(Math.abs(refit.picture.width - fit.picture.width) < 1, `Escape returns the picture to fit: ${refit.picture.width}px vs ${fit.picture.width}px`);

    await page.key('ArrowRight', { keyCode: 39 });
    await page.shown('tall.png');
    assert.equal((await page.state()).currentThumbnail, 'tall.png', 'the strip follows the arrow key');

    const thumbnail = await page.evaluate(`(() => {
      const rect = document.querySelector('[data-image-strip] [aria-label="icon.png"]').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await page.click(thumbnail.x, thumbnail.y);
    await page.shown('icon.png');
    const last = await page.state();
    assert.deepEqual(last.openChanges, [], 'a press on the strip never closes the viewer');
    assert.equal(await page.evaluate(`document.querySelector('[aria-label="Next image"]').disabled`), true, 'the next arrow turns inactive at the end');
    await page.key('ArrowRight', { keyCode: 39 });
    assert.equal((await page.state()).alt, 'icon.png', 'stepping stops at the last picture');

    const iconCentre = { x: last.picture.left + last.picture.width / 2, y: last.picture.top + last.picture.height / 2 };
    await page.mouse('mouseWheel', iconCentre.x, iconCentre.y, { button: 'none', deltaX: 0, deltaY: -240, modifiers: 2 });
    await wait(500);
    const grown = await page.state();
    assert.ok(grown.frame.width > last.frame.width * 4 && grown.frame.height > last.frame.height * 4, `a zoomed small picture is seen through the full frame, ${JSON.stringify({ fit: last.frame, zoomed: grown.frame })}`);
    await page.evaluate(`document.querySelector('[aria-label="Fit the image to the panel"]').click()`);
    await wait(400);
    const shrunk = await page.state();
    assert.ok(Math.abs(shrunk.frame.width - last.frame.width) < 1 && Math.abs(shrunk.picture.width - 64) < 1, `Fit returns the card to the picture's size, ${JSON.stringify(shrunk.frame)}`);

    await page.evaluate(`document.querySelector('[data-image-strip] [aria-current="true"]').focus()`);
    await page.key('Home', { keyCode: 36 });
    assert.equal((await page.state()).focusedThumbnail, 'wide.png', 'Home moves along the strip');
    await page.key('End', { keyCode: 35 });
    assert.equal((await page.state()).focusedThumbnail, 'icon.png', 'End moves along the strip');

    await page.key('Escape', { keyCode: 27 });
    await page.until('window.openChanges.length === 1', 'Escape at fit to close');
    assert.deepEqual((await page.state()).openChanges, [false], 'Escape at fit closes the viewer');
  });
});

test('on a phone a pinch zooms, a tap hides the bar, a sideways swipe pages and stops at the ends, and a long swipe down closes', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  await withBrowser(async (page, url) => {
    const pendingShareSheet = `(() => {
      window.shares = [];
      navigator.canShare = () => true;
      navigator.share = (data) => new Promise((resolve) => { window.shares.push(data.files?.[0]?.name); window.closeShareSheet = resolve; });
      return true;
    })()`;
    await page.open(url, { width: 390, height: 844, mobile: true, touch: true }, { images: GALLERY, isMobile: true }, pendingShareSheet);
    const fit = await page.state();
    assert.ok(Math.abs(fit.picture.width - 390) < 1, `a wide picture fills the phone's width at fit, ${JSON.stringify(fit.picture)}`);
    assert.equal(fit.barHidden, false, 'the bar shows on open');

    await page.touch('touchStart', [[150, 420], [240, 420]]);
    for (let step = 1; step <= 8; step += 1) await page.touch('touchMove', [[150 - step * 15, 420], [240 + step * 15, 420]]);
    await page.touch('touchEnd', [[360, 420, 1]]);
    await wait(600);
    const pinched = await page.state();
    assert.ok(pinched.picture.width > fit.picture.width * 2, `a pinch zooms the picture, ${JSON.stringify(pinched.picture)}`);
    for (let step = 1; step <= 5; step += 1) {
      await page.touch('touchMove', [[30 + step * 20, 420, 0]]);
      await wait(16);
    }
    await page.touch('touchEnd', []);
    await wait(400);
    const carried = await page.state();
    assert.ok(carried.picture.left > pinched.picture.left + 50, `the finger left on the screen after a pinch carries on panning, ${JSON.stringify({ pinched: pinched.picture, carried: carried.picture })}`);
    assert.equal(carried.barHidden, false, 'lifting that finger is not a tap');

    await page.swipe([300, 420], [120, 420]);
    const panned = await page.state();
    assert.equal(panned.alt, 'wide.png', 'a sideways move on a zoomed picture pans instead of paging');
    assert.ok(panned.picture.left < carried.picture.left, 'the zoomed picture follows the finger');

    await page.key('Escape', { keyCode: 27 });
    await wait(400);
    assert.ok(Math.abs((await page.state()).picture.width - fit.picture.width) < 1, 'Escape returns a zoomed picture to fit');

    await page.tap(200, 420);
    await wait(500);
    assert.equal((await page.state()).barHidden, true, 'a single tap hides the bar and the strip');
    await page.tap(200, 420);
    await wait(500);
    const shownAgain = await page.state();
    assert.equal(shownAgain.barHidden, false, 'a second tap shows them again');
    assert.deepEqual(shownAgain.openChanges, [], 'a tap never closes the viewer');

    await page.evaluate(`document.querySelector('[aria-label="Share"]').click()`);
    assert.deepEqual(await page.evaluate('window.shares'), ['wide.png'], 'Share hands the picture to the system sheet');
    await page.tap(200, 600);
    await wait(500);
    assert.equal((await page.state()).barHidden, false, 'a tap that closes the system share sheet does not also hide the bar');
    await page.evaluate('window.closeShareSheet(); true');
    await page.settle();
    await page.tap(200, 600);
    await wait(500);
    assert.equal((await page.state()).barHidden, true, 'once the sheet has closed a tap hides the bar again');
    await page.tap(200, 600);
    await wait(500);

    await page.swipe([300, 420], [40, 425]);
    await page.shown('tall.png');
    assert.equal((await page.state()).currentThumbnail, 'tall.png', 'the strip follows a swipe');
    await page.swipe([300, 420], [40, 425]);
    await page.shown('icon.png');
    await page.swipe([300, 420], [40, 425]);
    const atEnd = await page.state();
    assert.equal(atEnd.alt, 'icon.png', 'a swipe past the last picture springs back');
    assert.equal(await page.evaluate(`document.querySelector('[data-image-frame] > div').style.transform`), '', 'the page returns to its place');
    await page.swipe([60, 420], [340, 425]);
    await page.shown('tall.png');

    await page.swipe([200, 300], [205, 360]);
    const nearRelease = await page.state();
    assert.deepEqual(nearRelease.openChanges, [], 'a short swipe down returns the picture');
    await page.swipe([200, 300], [205, 760]);
    await page.until('window.openChanges.length === 1', 'a long swipe down to close');
    assert.deepEqual((await page.state()).openChanges, [false], 'a long swipe down closes the viewer');
  });
});

test('on a tablet the card pages by swipe and a picture swiped away and back sits in its frame again', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  await withBrowser(async (page, url) => {
    const icons = [{ width: 64, height: 64, filename: 'first.png' }, { width: 64, height: 64, filename: 'second.png' }];
    await page.open(url, { width: 1024, height: 768, mobile: true, touch: true }, { images: icons, isMobile: true });
    assert.equal(await page.evaluate(`document.querySelector('[data-image-viewer]').getAttribute('data-image-viewer')`), 'card', 'a tablet gets the card');
    const before = await page.state();
    const middle = [before.picture.left + 32, before.picture.top + 32];

    await page.swipe([middle[0] + 150, middle[1]], [middle[0] - 150, middle[1] + 4]);
    await page.shown('second.png');
    await page.swipe([middle[0] - 150, middle[1]], [middle[0] + 150, middle[1] + 4]);
    await page.shown('first.png');
    await page.settle();
    const back = await page.state();
    assert.deepEqual(back.openChanges, [], 'swiping never closes the card');
    assert.ok(Math.abs(back.picture.left - back.frame.left) < 1 && Math.abs(back.picture.top - back.frame.top) < 1, `the picture is back in its frame, ${JSON.stringify({ picture: back.picture, frame: back.frame })}`);

    await page.open(url, { width: 1024, height: 768, mobile: true, touch: true }, { images: [GALLERY[0], GALLERY[2]], isMobile: true });
    const fit = await page.state();
    const centre = [Math.round(fit.picture.left + fit.picture.width / 2), Math.round(fit.picture.top + fit.picture.height / 2)];
    await page.tap(...centre);
    await wait(60);
    await page.tap(...centre);
    await wait(700);
    assert.ok((await page.state()).picture.width > fit.picture.width * 2, 'a double tap zooms the picture in the card');
    await page.touch('touchStart', [[centre[0] - 200, centre[1]], [centre[0] + 200, centre[1]]]);
    for (let step = 1; step <= 8; step += 1) {
      await page.touch('touchMove', [[centre[0] - 200 + step * 22, centre[1]], [centre[0] + 200 - step * 22, centre[1]]]);
      await wait(16);
    }
    await page.touch('touchEnd', [[centre[0] + 24, centre[1], 1]]);
    for (let step = 1; step <= 3; step += 1) {
      await page.touch('touchMove', [[centre[0] - 24 + step * 10, centre[1], 0]]);
      await wait(16);
    }
    await page.touch('touchEnd', []);
    await wait(900);
    const settled = await page.state();
    assert.ok(Math.abs(settled.picture.width - fit.picture.width) < 2 && Math.abs(settled.picture.left - fit.picture.left) < 2, `a pinch back below fit settles at fit even when the last finger drifts, ${JSON.stringify({ fit: fit.picture, settled: settled.picture })}`);
  });
});
