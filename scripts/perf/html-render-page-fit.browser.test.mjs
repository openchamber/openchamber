import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';


/**
 * A page an agent drew puts a `border` on its pictures, and the `width: 100%`
 * it gives them then resolved to the column width, so the border hung 2px
 * past the frame on each side of a row's last picture. An embedded frame
 * reaches the same place with no styling of the agent's own, through its user
 * agent border. That was enough scroll for a page that otherwise fits to carry
 * a horizontal scrollbar, in the chat and in full screen alike. The base
 * stylesheet sizes media border-box now; this runs the real document builder
 * in a browser and reads whether the page can scroll sideways.
 */

async function createPageFitFixture() {
  const fixture = createFixtureDir('html-render-page-fit');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/fixture.ts"></script></body></html>');
  writeFileSync(path.join(fixture, 'fixture.ts'), `
    import { buildHtmlRenderDocument, clampHtmlRenderHeight, readHtmlRenderFrameMessage } from '@/components/chat/message/parts/htmlRender';

    const theme = { appearance: 'light', variables: { '--background': '#fff' } };
    const IMAGE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='616' height='900'%3E%3C/svg%3E";
    const COLUMN = '<div class="col"><img src="' + IMAGE + '"></div>';
    const borderedPictures = '<!doctype html><style>'
      + '.row{display:flex;gap:17px}.col{flex:1 1 190px}'
      + 'img{width:100%;display:block;border:1px solid #000}'
      + 'iframe.bare{width:100%;display:block;height:120px}'
      + '</style><div class="row">' + COLUMN + COLUMN + COLUMN + '</div>'
      + '<iframe class="bare"></iframe>';
    const wideBlock = '<!doctype html><div style="width:1200px">wide</div>';

    Object.assign(window, { borderedPictures, wideBlock });

    (window as unknown as {
      measurePage: (html: string, width: number) => Promise<{ clientWidth: number; scrollWidth: number }>;
    }).measurePage = (html, width) => new Promise((resolve, reject) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'border:0;height:400px;width:' + width + 'px';
      frame.srcdoc = buildHtmlRenderDocument(html, theme as never, {});
      frame.onload = () => requestAnimationFrame(() => requestAnimationFrame(() => {
        const root = frame.contentDocument && frame.contentDocument.documentElement;
        if (!root) { reject(new Error('the frame has no document')); return; }
        resolve({ clientWidth: root.clientWidth, scrollWidth: root.scrollWidth });
        frame.remove();
      }));
      document.body.append(frame);
    });

    // Gives the frame each height the page reports, as the chat does, until
    // the page has been quiet for 1.8 s: rows added every 30 ms take 1.2 s,
    // and the page measures again only once they stop.
    (window as unknown as {
      settlePage: (html: string) => Promise<{ height: number; settled: boolean; reports: number[] }>;
    }).settlePage = (html) => new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'border:0;display:block;height:48px;width:720px';
      const reports: number[] = [];
      let quiet = 0;
      const finish = (settled: boolean) => {
        clearTimeout(quiet);
        clearTimeout(limit);
        window.removeEventListener('message', listen);
        const height = frame.clientHeight;
        frame.remove();
        resolve({ height, settled, reports });
      };
      const wait = () => { clearTimeout(quiet); quiet = window.setTimeout(() => finish(true), 1800); };
      const limit = window.setTimeout(() => finish(false), 8000);
      const listen = (event: MessageEvent) => {
        const message = event.source === frame.contentWindow ? readHtmlRenderFrameMessage(event) : null;
        if (message?.kind !== 'size') return;
        reports.push(message.height);
        frame.style.height = clampHtmlRenderHeight(message.height) + 'px';
        wait();
      };
      window.addEventListener('message', listen);
      frame.srcdoc = buildHtmlRenderDocument(html, theme as never, {});
      document.body.append(frame);
    });
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

/**
 * App screens an agent mocks up: a list of eight 48 px rows (384 px) beside
 * 300 px of content, sized to the frame. Each stayed a strip about 48 px tall
 * because its scrollers start below a header or inside padding (#9756). The
 * lists meant to scroll keep their height, and every page settles on one.
 */
const PANELS = `<aside>${'<div class="item">Needs you</div>'.repeat(8)}</aside><main><div style="height:300px"></div></main>`;
const HEADED = `<div class="app"><header></header><div class="row">${PANELS}</div></div>`;
const LIST = `<header></header>${PANELS.slice(0, PANELS.indexOf('<main>'))}`;
const shellPage = (css, body = HEADED) => `<!doctype html><style>*{box-sizing:border-box}header{height:44px}.item{height:48px}aside{width:200px}main{flex:1}${css}</style>${body}`;
const FLEX_SHELL = '.app{display:flex;flex-direction:column;height:100vh}.row{flex:1;display:flex;min-height:0}aside,main{overflow:auto}';
const OPENING = '@keyframes open{from{height:0}to{height:400px}}.open{height:400px;animation:open .5s linear}';
const OPENING_CONTENT = '<div style="height:300px"></div><div class="open"></div>';
const SHELL_PAGES = [
  ['flex shell with a header', shellPage(FLEX_SHELL), 428],
  ['grid shell with a header', shellPage('.app{display:grid;grid-template-rows:auto minmax(0,1fr);height:100vh}.row{display:flex;min-height:0}aside,main{overflow:auto}'), 428],
  ['height:100% shell with a header', shellPage(`${FLEX_SHELL}html,body,.app{height:100%}`), 428],
  ['calc(100vh) panels under a header', shellPage('.row{display:flex}aside,main{overflow:auto;height:calc(100vh - 44px)}'), 428],
  ['panels inside a padded body', shellPage('body{height:100vh;padding:12px}.app{display:flex;height:100%}aside,main{overflow:auto}', `<div class="app">${PANELS}</div>`), 408],
  ['shell with a footer', shellPage(`${FLEX_SHELL}footer{height:30px;flex:none}`, HEADED.replace(/<\/div>$/, '<footer></footer></div>')), 458],
  ['shell that hides its overflow', shellPage('.app{height:100vh;overflow:hidden}'), 728],
  ['side-by-side panels without a header', shellPage('.app{display:flex;height:100vh}aside,main{overflow:auto}', `<div class="app">${PANELS}</div>`), 384],
  ['min-height:100vh page', shellPage('.app{min-height:100vh}.row{display:flex}'), 428],
  ['fixed 160 px list', shellPage('aside{overflow:auto;height:160px}', LIST), 204],
  ['fixed 60 px list', shellPage('aside{overflow:auto;height:60px}', LIST), 104],
  ['fixed 60 px list redrawn on every resize', shellPage('aside{overflow:auto;height:60px}', `<div id="page"></div><script>const draw=()=>{document.getElementById('page').innerHTML=${JSON.stringify(LIST)}};draw();addEventListener('resize',draw)</script>`), 104],
  ['content that opens with a height animation under a header', shellPage(`${FLEX_SHELL}${OPENING}`, `<div class="app"><header></header><div class="row"><main>${OPENING_CONTENT}</main></div></div>`), 744],
  ['content that opens with a height animation, no header', shellPage(`main{height:100vh;overflow:auto}${OPENING}`, `<main>${OPENING_CONTENT}</main>`), 700],
  ...[8, 16, 30].map((ms) => [`40 rows added every ${ms} ms`, shellPage(FLEX_SHELL, `<div class="app"><header></header><div class="row"><main></main></div></div><script>let left=40;const timer=setInterval(()=>{document.querySelector('main').insertAdjacentHTML('beforeend','<div class="item"></div>');if(!--left)clearInterval(timer)},${ms})</script>`), 1964]),
];

async function assertPageFits(client, url) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const until = async (expression) => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await wait(25);
    }
    assert.fail(`Timed out waiting for ${expression}`);
  };
  const measure = (html, width) => evaluate(`window.measurePage(${JSON.stringify(html)}, ${width})`);

  await client.send('Page.enable');
  await client.send('Page.navigate', { url });
  await until('typeof window.measurePage === "function"');

  const bordered = await evaluate('borderedPictures');
  for (const width of [420, 720, 960]) {
    const page = await measure(bordered, width);
    assert.equal(page.scrollWidth, page.clientWidth, `a bordered picture at ${width}px: ${JSON.stringify(page)}`);
  }

  const wide = await evaluate('wideBlock');
  const scrollable = await measure(wide, 720);
  assert.ok(scrollable.scrollWidth > scrollable.clientWidth, `a wide page still scrolls: ${JSON.stringify(scrollable)}`);

  const settle = (html) => evaluate(`window.settlePage(${JSON.stringify(html)})`);
  const wrong = [];
  for (const [name, html, height] of SHELL_PAGES) {
    const page = await settle(html);
    if (page.height !== height || !page.settled) wrong.push(`${name}: expected ${height}, got ${JSON.stringify(page)}`);
  }
  // Its height follows the frame, so growing never shows all of it. It must
  // still stop at one height instead of swinging.
  const halfFrame = await settle(shellPage('aside{overflow:auto;max-height:50vh}', LIST));
  if (!halfFrame.settled || halfFrame.height > 100) wrong.push(`max-height:50vh list: ${JSON.stringify(halfFrame)}`);
  // A color transition in a fixed list, as on hover, is no reason to try again.
  const hovered = await settle(shellPage('aside{overflow:auto;height:60px}.item{transition:color .1s}', `${LIST}<script>setTimeout(()=>{document.querySelector('.item').style.color='red'},600)</script>`));
  if (hovered.height !== 104 || hovered.reports.length > 4) wrong.push(`color transition in a fixed list: ${JSON.stringify(hovered)}`);
  // Content always taller than its box, on a page that never stops changing,
  // must not pass for content still arriving: that grew the frame to its limit.
  const restless = await settle(shellPage(FLEX_SHELL, '<div class="app"><header></header><div class="row"><main><div style="height:150%"></div></main></div></div><script>setInterval(()=>{const mark=document.createElement("i");document.body.append(mark);mark.remove()},16)</script>'));
  if (!restless.settled || restless.height > 100) wrong.push(`content 150% of its box on a changing page: ${JSON.stringify(restless)}`);
  assert.deepEqual(wrong, []);
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}
test('bordered pictures and a bare embedded frame stay inside the frame; a wide page still scrolls; an app screen gets its full height', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000,
}, async () => {
  const fixture = await createPageFitFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await assertPageFits(client, fixture.url);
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
