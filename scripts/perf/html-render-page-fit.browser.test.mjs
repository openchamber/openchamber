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
    import { buildHtmlRenderDocument, clampHtmlRenderHeight, htmlRenderReportSizeMessage, readHtmlRenderFrameMessage } from '@/components/chat/message/parts/htmlRender';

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
      settlePage: (html: string, startHeight?: number) => Promise<{ height: number; settled: boolean; reports: number[] }>;
    }).settlePage = (html, startHeight = 48) => new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'border:0;display:block;width:720px;height:' + startHeight + 'px';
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
        if (message?.kind !== 'size' && message?.kind !== 'try-size') return;
        // Only shown heights count as reports; a try resizes the frame unseen.
        if (message.kind === 'size') reports.push(message.height);
        frame.style.height = clampHtmlRenderHeight(message.height) + 'px';
        wait();
      };
      window.addEventListener('message', listen);
      frame.srcdoc = buildHtmlRenderDocument(html, theme as never, {});
      document.body.append(frame);
    });

    // Leaves the chat once the page has its first height, changes the page
    // while nobody listens, then comes back and asks for the height, as the
    // chat does. Resolves to the height before leaving and the one after.
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    (window as unknown as {
      returnToPage: (html: string, hidden: 'display' | 'visibility', before: number, after: number) => Promise<number[]>;
    }).returnToPage = async (html, hidden, before, after) => {
      const frame = document.createElement('iframe');
      // Sandboxed as in the chat: the page then runs in its own process and
      // hears the request before it has layout again.
      frame.setAttribute('sandbox', 'allow-scripts allow-forms');
      frame.style.cssText = 'border:0;display:block;width:720px;height:48px';
      const listen = (event: MessageEvent) => {
        const message = event.source === frame.contentWindow ? readHtmlRenderFrameMessage(event) : null;
        if (message?.kind === 'size' || message?.kind === 'try-size') frame.style.height = clampHtmlRenderHeight(message.height) + 'px';
      };
      const settleAt = async (height: number) => {
        // Reading the height at once would lay the page out before it hears
        // the request, which the chat does not do.
        await pause(50);
        for (let waited = 0; waited < 4000 && frame.clientHeight !== height; waited += 50) await pause(50);
        await pause(300);
        return frame.clientHeight;
      };
      window.addEventListener('message', listen);
      frame.srcdoc = buildHtmlRenderDocument(html, theme as never, {});
      document.body.append(frame);
      const first = await settleAt(before);

      window.removeEventListener('message', listen);
      if (hidden === 'display') frame.style.display = 'none';
      else frame.style.visibility = 'hidden';
      await pause(100);
      frame.contentWindow?.postMessage('add-rows', '*');
      await pause(300);

      frame.style.display = 'block';
      frame.style.visibility = 'visible';
      window.addEventListener('message', listen);
      frame.contentWindow?.postMessage(htmlRenderReportSizeMessage(), '*');
      const last = await settleAt(after);
      window.removeEventListener('message', listen);
      frame.remove();
      return [first, last];
    };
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

  const settle = (html, startHeight = 48) => evaluate(`window.settlePage(${JSON.stringify(html)}, ${startHeight})`);
  const wrong = [];
  // Reopened at a saved height that no longer fits, as after a reload in a
  // narrower chat: the panel must not keep a scrollbar of its own.
  const reopened = await settle(shellPage(FLEX_SHELL), 300);
  if (reopened.height !== 428 || !reopened.settled) wrong.push(`shell reopened at 300 px: ${JSON.stringify(reopened)}`);
  // A list meant to scroll: the chat never sees the taller frame it was tried in.
  // A page still loading may report less than its full height first.
  const fixedList = await settle(shellPage('aside{overflow:auto;height:160px}', LIST));
  if (fixedList.height !== 204 || fixedList.reports.some((height) => height > 204)) wrong.push(`fixed list showed a try: ${JSON.stringify(fixedList)}`);
  for (const [name, html, height] of SHELL_PAGES) {
    const page = await settle(html);
    if (page.height !== height || !page.settled) wrong.push(`${name}: expected ${height}, got ${JSON.stringify(page)}`);
  }
  // A chat the user left is hidden without layout, or on desktop keeps it. What
  // the page reported meanwhile is lost, so it answers when the chat returns.
  const growing = shellPage(FLEX_SHELL, `<div class="app"><header></header><div class="row"><main>${'<div class="item"></div>'.repeat(5)}</main></div></div><script>addEventListener('message',(event)=>{if(event.data==='add-rows')document.querySelector('main').insertAdjacentHTML('beforeend','<div class="item"></div>'.repeat(5))})</script>`);
  for (const hidden of ['display', 'visibility']) {
    for (let round = 1; round <= 4; round += 1) {
      const heights = await evaluate(`window.returnToPage(${JSON.stringify(growing)}, '${hidden}', 284, 524)`);
      if (heights[0] !== 284 || heights[1] !== 524) wrong.push(`changed while hidden by ${hidden}, round ${round}: expected 284 then 524, got ${JSON.stringify(heights)}`);
    }
  }
  // Its height follows the frame, so growing never shows all of it. It must
  // still stop at one height instead of swinging.
  const halfFrame = await settle(shellPage('aside{overflow:auto;max-height:50vh}', LIST));
  if (!halfFrame.settled || halfFrame.height > 100) wrong.push(`max-height:50vh list: ${JSON.stringify(halfFrame)}`);
  // Content sized to the frame with a transition: measuring again each time the
  // transition ended grew the frame without end.
  const easing = await settle(shellPage(`${FLEX_SHELL}.x{min-height:100vh;transition:all .3s}`, '<div class="app"><header></header><div class="row"><main><div class="x"></div></main></div></div>'));
  if (!easing.settled || easing.height > 100) wrong.push(`frame-sized content with a transition: ${JSON.stringify(easing)}`);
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
