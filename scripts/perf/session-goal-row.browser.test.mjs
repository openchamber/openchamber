import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOCALES = ['en', 'ar', 'de', 'es', 'fr', 'gl', 'he', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW'];
// The app draws in the system font, so the same row measures differently on
// every host: CI's Ubuntu falls back to DejaVu Sans, a much wider face than the
// Noto Sans of a developer's Linux. The fixture draws in fonts pdfjs-dist already
// ships to the UI, so the measurement is the same everywhere: Liberation Sans for
// an Arial-width system font, and its bold cut drawn at normal weight to stand in
// for a wide one such as DejaVu Sans.
const STANDARD_FONTS = path.join(
  path.dirname(createRequire(path.join(repo, 'packages/ui/package.json')).resolve('pdfjs-dist/package.json')),
  'standard_fonts',
);
const TEST_FONTS = [
  { family: 'OC Test Liberation Sans', painted: 'Liberation Sans', file: path.join(STANDARD_FONTS, 'LiberationSans-Regular.ttf') },
  { family: 'OC Test Wide Sans', painted: 'Liberation Sans', file: path.join(STANDARD_FONTS, 'LiberationSans-Bold.ttf') },
];
const NARROW_WIDTHS = [360, 375, 390];
// The row's own width above which a paused goal shows its token count again (28rem).
const WIDE_WIDTH = 768;

/**
 * A paused goal's row on a phone holds the objective, the hint that the goal
 * stays paused while the user chats and Resume on one line. A token count with
 * a budget once shared that line and cut the hint down to "Paused w…", so the
 * explanation was gone exactly where a tooltip cannot bring it back. A narrow
 * row now leaves the count to the goal dialog. This renders the real
 * SessionGoalRow, inline and in the activity card that holds it above the
 * composer, with the UI stylesheet in the phone layout, with a long
 * objective and a token budget, in every locale and in a normal and a wide
 * font, and reads whether the hint and Resume are whole. Only the row's data
 * hooks and its action are stubbed, so the row's own markup and classes are
 * what is measured. Scripts Liberation Sans lacks still come from the host.
 */

async function createGoalRowFixture() {
  const fixture = createFixtureDir('session-goal-row');
  // Served from the fixture itself: a linked worktree resolves pdfjs-dist into
  // another checkout, outside the server's allowed paths, and a Windows path
  // does not form a URL.
  const publicDir = path.join(fixture, 'public');
  mkdirSync(publicDir);
  for (const font of TEST_FONTS) copyFileSync(font.file, path.join(publicDir, path.basename(font.file)));
  const fontStyle = `<style>${TEST_FONTS.map((font) => `@font-face{font-family:"${font.family}";font-weight:400;src:url("/${path.basename(font.file)}") format("truetype")}`).join('')}</style>`;
  writeFileSync(path.join(fixture, 'index.html'), `<!doctype html><html class="mobile-pointer"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${fontStyle}</head><body><div id="root" style="margin:0 12px"></div><script type="module" src="/fixture.tsx"></script></body></html>`);
  writeFileSync(path.join(fixture, 'goal-stub.ts'), `
    const goal = {
      id: 'goal', objective: 'Write a twelve-chapter illustrated guide to sourdough baking in docs/, one markdown file per chapter',
      status: 'paused', tokensUsed: 123418, tokenBudget: 2000000,
    };
    const run = { originalSessionID: 'ses_fixture', reviewSessionID: 'ses_review', directory: '/repo', status: 'running', step: 'implement' };
    export const useAutoReviewStore = (select) => select({ run });
    export const selectAutoReviewRun = () => (state) => state.run;
    export const useChatSessionSelection = () => shown.session;
    export const stopExtensionWaits = async () => {};
    export const stopPrWatch = async () => {};
    export const useSessionGoal = () => ({ goal, enabled: true });
    export const useGoalObjectiveContent = () => goal.objective;
    export const useSessionStatus = () => ({ type: 'idle' });
    export const setSessionGoalStatus = async () => {};
    export const hasActiveSubagent = () => false;
    export const useGlobalSessionStatusStore = (select) => select({ activeSessionIds: new Set() });
    export const useGlobalSessionsStore = (select) => select({ entityById: new Map() });
    const shown = { session: { sessionId: 'ses_fixture', directory: '/repo' }, early: false };
    export const useShownSession = () => shown;
    export const FormMarkdown = () => null;
    export const InlineDictationButton = () => null;
    export const clipboardImages = () => [];
    export const prepareFormFiles = async () => ({ files: [], tooLarge: [], unreadable: [] });
    export const withFormFiles = () => [];
    export const MAX_SAVED_ATTACHMENT_BYTES = 0;
  `);
  const imports = LOCALES.map((locale, index) => `import { dict as d${index} } from '@/lib/i18n/messages/${locale}';`).join('\n');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { useExtensionWaitsStore } from '@/sync/extension-waits';
    import { usePrWatchStore } from '@/sync/pr-watch';
    import { PullRequestWatchStrip } from '@/components/chat/PullRequestWatchStrip';
    import { AutoReviewStrip } from '@/components/chat/AutoReviewStrip';
    import { ExtensionWaitStrip } from '@/components/chat/ExtensionWaitStrip';
    import { SessionGoalRow as GoalRow } from '@/components/chat/SessionGoalRow';
    import { FormFieldControl } from '@/components/chat/FormFieldControl';
    import { SessionActivity } from '@/components/chat/composer/ui/SessionActivity';
    import { createActivityRow } from '@/components/chat/composer/state/activityRow';
    import { ActivityRowContext } from '@/hooks/useActivityRow';
    import { I18nContext } from '@/lib/i18n/react-context';
    import { formatTemplate } from '@/lib/i18n/format';
    import '@/index.css';
    ${imports}

    useExtensionWaitsStore.setState({ bySession: new Map([['ses_fixture', [{ waitId: 'w', sessionID: 'ses_fixture', directory: '/repo', source: 'kit/reply', extension: 'Wait Kit', title: 'a colleague who reads the draft of the release announcement before it goes out', label: null, startedAt: 1, status: 'waiting' }]]]) });
    let longRows = false;
    let watchRows = false;
    let i18n;
    const fields = [{ key: 'answer', type: 'string' }, { key: 'count', type: 'number' }];
    const visibleStop = (row) => [...row.querySelectorAll('button[aria-label]')].find((button) => button.getBoundingClientRect().width > 0);
    const SessionGoalRow = (props) => (watchRows ? <><AutoReviewStrip /><PullRequestWatchStrip sessionId={props.sessionId} /></>
      : longRows ? <><AutoReviewStrip /><ExtensionWaitStrip sessionId={props.sessionId} /></> : <GoalRow {...props} />);
    window.measureFormFields = async (font) => {
      window.renderGoalRow('en', font, true);
      await window.activitySettled();
      const host = document.querySelector('.oc-activity-card').appendChild(document.createElement('div'));
      const form = createRoot(host);
      flushSync(() => form.render(<I18nContext.Provider value={i18n}>{fields.map((field) => <FormFieldControl key={field.key} field={field} values={{}} missing={[]} showErrors={false} isResponding={false} updateValue={() => {}} onTextKeyDown={() => {}} />)}</I18nContext.Provider>));
      host.append(document.createElement('select'));
      const sizes = [...host.querySelectorAll('input, textarea, select')].map((field) => [field.type, getComputedStyle(field).fontSize]);
      form.unmount();
      host.remove();
      return sizes;
    };
    window.renderWatchRows = (font, titles) => {
      usePrWatchStore.setState({ bySession: new Map([['ses_fixture', titles.map((title, index) => ({ sessionID: 'ses_fixture', directory: '/repo', url: 'https://github.com/o/r/pull/' + (1000 + index), number: 1000 + index, title, status: 'pending', startedAt: index }))]]) });
      watchRows = true;
      window.renderGoalRow('en', font, true);
      watchRows = false;
      document.querySelector('[data-activity-part=watch]').click();
    };
    window.activitySettled = async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      await frame();
      await Promise.allSettled(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished));
      await frame();
      await frame();
      return true;
    };
    window.measureWatchCard = () => {
      const card = document.querySelector('.oc-activity-card');
      const section = card.querySelector('[data-section=watch]');
      return { scrollTop: card.scrollTop, height: card.clientHeight, sectionHeight: section.offsetHeight,
        overflow: Math.max(card.scrollWidth - card.clientWidth, document.documentElement.scrollWidth - innerWidth) };
    };
    window.scrollWatchCard = (index) => {
      const card = document.querySelector('.oc-activity-card');
      const row = card.querySelectorAll('[data-section=watch] .oc-composer-row')[index];
      card.scrollTop += row.getBoundingClientRect().top - card.getBoundingClientRect().top - 100;
    };
    window.measureWatchRows = () => [...document.querySelectorAll('[data-section=watch] .oc-composer-row')].map((row) => {
      const toggle = row.querySelector('button[aria-expanded]');
      const stopButton = visibleStop(row);
      const stop = stopButton?.getBoundingClientRect();
      const card = row.closest('.oc-activity-card').getBoundingClientRect();
      const title = toggle.querySelector('[dir=auto]');
      const status = title.nextElementSibling;
      const text = visibleText(toggle);
      const titleText = visibleText(title);
      const box = row.getBoundingClientRect();
      const number = visibleText(toggle.querySelector('[dir=ltr]'));
      const firstLine = (number.top + number.bottom) / 2;
      return {
        open: toggle.getAttribute('aria-expanded') === 'true',
        top: box.top,
        x: titleText.left + 20,
        y: firstLine,
        inView: box.top >= card.top && firstLine <= card.bottom,
        lines: Math.round((text.bottom - text.top) / parseFloat(getComputedStyle(toggle).lineHeight)),
        spare: box.height - toggle.getBoundingClientRect().height,
        stop: stop ? stopButton.textContent || 'x' : null,
        stopBeside: Boolean(stop) && Math.abs((stop.top + stop.bottom) / 2 - firstLine) <= 2,
        stopInside: Boolean(stop) && inside(stop, box) && box.left >= card.left && box.right <= card.right,
        titleWhole: title.scrollWidth <= title.clientWidth && title.scrollHeight <= title.clientHeight && inside(titleText, title.getBoundingClientRect()) && inside(titleText, box),
        whole: box.top >= card.top && box.bottom <= card.bottom,
        height: box.height,
        cardBottom: card.bottom,
        statusShown: status.getBoundingClientRect().width > 1 && inside(status.getBoundingClientRect(), box),
      };
    });
    window.renderLongRows = (locale, font) => {
      longRows = true;
      window.renderGoalRow(locale, font, true);
      longRows = false;
    };
    const visibleText = (element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const rects = [];
      while (walker.nextNode()) {
        if (walker.currentNode.parentElement.closest('.sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        rects.push(...range.getClientRects());
      }
      const [left, top] = ['left', 'top'].map((side) => Math.min(...rects.map((rect) => rect[side])));
      const [right, bottom] = ['right', 'bottom'].map((side) => Math.max(...rects.map((rect) => rect[side])));
      return { left, right, top, bottom };
    };
    const inside = (inner, outer) => inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5 && inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5;
    window.measureLongRows = () => {
      const card = document.querySelector('.oc-activity-card');
      return [...card.querySelectorAll('.oc-composer-row')].map((row) => {
        const text = row.querySelector(':scope > .flex-1');
        const lines = visibleText(text);
        const box = row.getBoundingClientRect();
        const actions = [...row.querySelectorAll('button')];
        return {
          section: row.closest('[data-section]').dataset.section,
          minHeight: getComputedStyle(row).minHeight,
          lines: Math.round((lines.bottom - lines.top) / parseFloat(getComputedStyle(text).lineHeight)),
          textWhole: text.scrollWidth <= text.clientWidth && text.scrollHeight <= text.clientHeight && inside(lines, box),
          rowWhole: inside(box, row.closest('.oc-activity-fold').getBoundingClientRect()),
          actionsInside: actions.length > 0 && actions.every((action) => inside(visibleText(action), box) && inside(action.getBoundingClientRect(), card.getBoundingClientRect())),
          actionsBelow: actions.every((action) => visibleText(action).top >= lines.bottom - 0.5),
        };
      });
    };

    const dicts = { ${LOCALES.map((locale, index) => `'${locale}': d${index}`).join(', ')} };
    const root = createRoot(document.getElementById('root'));
    const activityRow = createActivityRow();
    let revision = 0;
    window.renderGoalRow = (locale, font, inCard) => {
      document.documentElement.style.setProperty('--font-sans', JSON.stringify(font));
      const direction = locale === 'ar' || locale === 'he' ? 'rtl' : 'ltr';
      document.documentElement.dir = direction;
      document.documentElement.lang = locale;
      i18n = { locale, direction, locales: [locale], setLocale() {}, label: (value) => value, t: (key, params) => formatTemplate(dicts[locale][key], params) };
      flushSync(() => root.render(<I18nContext.Provider key={++revision} value={i18n}><div style={{ position: 'relative', marginTop: 400 }}><ActivityRowContext.Provider value={activityRow}><SessionActivity enabled={inCard}><SessionGoalRow sessionId="ses_fixture" directory="/repo" /></SessionActivity></ActivityRowContext.Provider></div></I18nContext.Provider>));
    };
    window.measureGoalRow = () => {
      const row = document.querySelector('.oc-composer-row');
      const [, , hint, usage] = row.children;
      const resumeLabel = dicts[document.documentElement.lang]['chat.goal.action.resume'];
      const button = [...row.querySelectorAll('button')].find((candidate) => candidate.textContent.trim() === resumeLabel);
      if (!button) return { resumeLabel, resumeFound: false };
      const label = [...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      const labelRange = document.createRange();
      labelRange.selectNodeContents(label);
      const labelBox = labelRange.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(hint);
      const rowBox = row.getBoundingClientRect();
      const buttonBox = button.getBoundingClientRect();
      const hintBox = hint.getBoundingClientRect();
      const usageBox = usage.getBoundingClientRect();
      const usageText = document.createRange();
      usageText.selectNodeContents(usage);
      const rtl = document.documentElement.dir === 'rtl';
      return {
        hint: hint.textContent,
        expectedHint: dicts[document.documentElement.lang]['chat.goal.row.pausedHint'],
        hintText: text.getBoundingClientRect().width,
        hintBox: hintBox.width,
        hintBesideResume: rtl ? hintBox.left >= buttonBox.right - 0.5 : hintBox.right <= buttonBox.left + 0.5,
        usage: usage.textContent,
        usageShown: usageBox.width > 0,
        usageWhole: usageText.getBoundingClientRect().width <= usageBox.width + 0.01,
        resumeFound: true,
        resumeLabelWhole: labelBox.width > 0 && labelBox.left >= buttonBox.left - 0.5 && labelBox.right <= buttonBox.right + 0.5 && button.scrollWidth <= button.clientWidth,
        resumeInside: buttonBox.left >= rowBox.left - 0.5 && buttonBox.right <= rowBox.right + 0.5,
        overflow: row.scrollWidth - row.clientWidth,
        textSizes: [...new Set([hint, button].map((element) => getComputedStyle(element).fontSize))],
      };
    };
  `);
  const stub = path.join(fixture, 'goal-stub.ts');
  return { fixture, ...await serveFixture({ root: fixture, aliases: [
    { find: /^@\/hooks\/useSessionGoal$/, replacement: stub },
    { find: /^@\/sync\/sync-context$/, replacement: stub },
    { find: /^@\/lib\/sessionGoalActions$/, replacement: stub },
    { find: /^@\/sync\/extension-waits-sync$/, replacement: stub },
    { find: /^@\/sync\/pr-watch-sync$/, replacement: stub },
    { find: /^@\/stores\/useAutoReviewStore$/, replacement: stub },
    { find: /^\.\/chatColumnSession$/, replacement: stub },
    { find: /^\.\/FormMarkdown$/, replacement: stub },
    { find: /^@\/components\/dictation\/InlineDictationButton$/, replacement: stub },
    { find: /^@\/components\/comments\/useCommentImagePaste$/, replacement: stub },
    { find: /^\.\/formAnswerFiles$/, replacement: stub },
    { find: /^@\/sync\/input-store$/, replacement: stub },
    { find: /^@\/sync\/global-session-status$/, replacement: stub },
    { find: /^@\/stores\/useGlobalSessionsStore$/, replacement: stub },
    { find: /^(?:\.\.\/)+column\/useShownSession$/, replacement: stub },
  ] }) };
}

async function assertWatchRows(client, evaluate) {
  const long = `Keep the retry budget of a reconnecting stream ${'across every restart of the server '.repeat(2)}in ${'packages/web/server/lib/'.repeat(3)}index.js`;
  const settled = () => evaluate('window.activitySettled()');
  const rows = () => evaluate('window.measureWatchRows()');
  const tap = async ({ x, y }) => {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const click = async ({ x, y }) => {
    for (const type of ['mousePressed', 'mouseReleased']) await client.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const toggleInPlace = async (index, press, open) => {
    const before = (await rows())[index];
    assert.ok(before.inView, `row ${index} is on screen before the press: ${JSON.stringify(before)}`);
    await press(before);
    await settled();
    const after = (await rows())[index];
    const where = `row ${index}: ${JSON.stringify({ before, after })}`;
    assert.equal(after.open, open, `the press ${open ? 'opens' : 'closes'} the row, ${where}`);
    const fits = !open || before.top + after.height <= after.cardBottom;
    if (fits) assert.ok(Math.abs(after.top - before.top) <= 1, `the pressed line stays in place, ${where}`);
    else assert.ok(after.whole, `a row that opens past the card's edge scrolls into view, ${where}`);
    return after;
  };
  const assertClosed = (row, where) => {
    assert.ok(!row.open && row.lines === 1 && row.spare <= 8, `a closed row is one line high, ${where}`);
    assert.equal(row.stop, null, `on touch a closed row that opens has no button a slip can press, ${where}`);
    assert.ok(!row.statusShown, `a closed row leaves its state to the icon, ${where}`);
  };
  const show = async (titles) => {
    await evaluate(`window.renderWatchRows(${JSON.stringify(TEST_FONTS[0].family)}, ${JSON.stringify(titles)})`);
    await settled();
  };

  await show(Array.from({ length: 30 }, (_, index) => (index % 2 ? 'Short' : long)));
  const closed = await rows();
  assert.equal(closed.length, 30);
  closed.forEach((row, index) => assertClosed(row, `row ${index}: ${JSON.stringify(row)}`));
  await evaluate('window.scrollWatchCard(14)');
  for (const index of [14, 13]) {
    const row = await toggleInPlace(index, tap, true);
    assert.ok(row.titleWhole && row.statusShown && row.stop === 'Stop watching' && row.stopInside, `an open row shows its whole title, its state and Stop watching: ${JSON.stringify(row)}`);
  }
  const opened = await rows();
  assert.ok(opened[14].lines > 3 && opened[14].titleWhole, `the long title takes the lines it needs: ${JSON.stringify(opened[14])}`);
  assertClosed(opened[15], `beside open rows: ${JSON.stringify(opened[15])}`);
  assert.equal((await evaluate('window.measureWatchCard()')).overflow, 0, 'nothing overflows sideways');
  await toggleInPlace(14, tap, false);

  await show(Array.from({ length: 30 }, () => 'A title that takes a few lines once its row is open on a phone'));
  const lowest = await toggleInPlace((await rows()).findLastIndex((row) => row.inView), tap, true);
  assert.ok(lowest.lines > 2 && lowest.whole && lowest.statusShown, `the lowest row on screen opens into view: ${JSON.stringify(lowest)}`);
  await toggleInPlace((await rows()).findIndex((row) => row.whole), tap, true);

  await show(['', 'Short']);
  assert.equal(await evaluate("document.querySelector('[data-section=watch] .oc-watch-stop').getBoundingClientRect().width >= 36"), true, 'a row that cannot open keeps its x');

  await show(Array.from({ length: 6 }, () => long));
  const card = await evaluate('window.measureWatchCard()');
  assert.ok(card.scrollTop > 0 && card.sectionHeight < card.height, `opening scrolled down to a section that fits: ${JSON.stringify(card)}`);
  await toggleInPlace(4, click, true);
}

async function assertWatchRowsWithMouse(client, evaluate, open) {
  for (const [width, words] of [[900, true], [420, false]]) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
    await open();
    await evaluate("document.documentElement.className = ''");
    await evaluate(`window.renderWatchRows(${JSON.stringify(TEST_FONTS[0].family)}, ['Short', ${JSON.stringify('A long title that is cut at its end '.repeat(5))}])`);
    await evaluate('window.activitySettled()');
    for (const row of await evaluate('window.measureWatchRows()')) {
      const where = `with a mouse at ${width}px: ${JSON.stringify(row)}`;
      assert.ok(row.lines === 1 && row.stop === 'x' && row.stopBeside && row.stopInside, `the x ends the one line, ${where}`);
      assert.equal(row.statusShown, words, `a closed row says its state in words only where it is wide enough, ${where}`);
    }
  }
}

async function assertHintFits(client, url) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const until = async (expression) => {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await wait(50);
    }
    assert.fail(`Timed out waiting for ${expression}`);
  };

  const paintedFonts = async () => {
    const { root } = await client.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.oc-composer-row > :nth-child(3)' });
    const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId });
    return fonts.map((font) => `${font.familyName}${font.isCustomFont ? ' (web font)' : ''}`);
  };

  await client.send('Page.enable');
  await client.send('DOM.enable');
  await client.send('CSS.enable');
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  for (const width of [...NARROW_WIDTHS, WIDE_WIDTH]) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
    await client.send('Page.navigate', { url });
    await until('typeof window.renderGoalRow === "function"');
    for (const font of TEST_FONTS) {
      const loaded = await evaluate(`document.fonts.load('16px "${font.family}"').then((faces) => faces.length)`);
      assert.ok(loaded > 0, `the test font ${font.file} did not load`);
    }
    if (width === 375) {
      await assertWatchRows(client, evaluate);
      const fields = await evaluate(`window.measureFormFields(${JSON.stringify(TEST_FONTS[0].family)})`);
      assert.deepEqual(fields, [['textarea', '16px'], ['number', '16px'], ['select-one', '16px']], 'fields in the card keep the size below which iOS zooms in');
    }
    for (const locale of width < 390 ? LOCALES : []) {
      await evaluate(`window.renderLongRows(${JSON.stringify(locale)}, ${JSON.stringify(TEST_FONTS[0].family)})`);
      await evaluate('document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => resolve(true))))');
      const rows = await evaluate('window.measureLongRows()');
      const where = `${locale} at ${width}px: ${JSON.stringify(rows)}`;
      assert.deepEqual(rows.map((row) => row.section), ['review', 'wait'], where);
      assert.ok(rows[1].lines >= 2, `the wait takes several lines, ${where}`);
      for (const row of rows) {
        assert.ok(row.textWhole && row.rowWhole, `the ${row.section} row in the card is not cut, ${where}`);
        assert.ok(row.actionsInside, `the ${row.section} row keeps its actions inside the card, ${where}`);
        assert.ok(row.lines === 1 || row.actionsBelow, `the actions go below a ${row.section} text of several lines, ${where}`);
      }
    }
    for (const font of TEST_FONTS) {
      for (const [locale, inCard] of LOCALES.flatMap((name) => [[name, false], [name, true]])) {
        await evaluate(`window.renderGoalRow(${JSON.stringify(locale)}, ${JSON.stringify(font.family)}, ${inCard})`);
        await evaluate('document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => resolve(true))))');
        const row = await evaluate('window.measureGoalRow()');
        const where = `${locale} ${inCard ? 'in the activity card' : 'inline'} in ${font.family} at ${width}px: ${JSON.stringify(row)}`;
        if (!['ar', 'he', 'ja', 'ko', 'zh-CN', 'zh-TW'].includes(locale)) {
          assert.deepEqual(await paintedFonts(), [`${font.painted} (web font)`], `the hint is drawn in the test font, ${where}`);
        }
        assert.ok(row.resumeFound, `Resume shows its localized label, ${where}`);
        assert.ok(row.resumeLabelWhole, `Resume's label shows whole beside its icon, ${where}`);
        assert.ok(row.expectedHint && row.hint === row.expectedHint, `the localized hint renders, ${where}`);
        assert.ok(row.hintText <= row.hintBox + 0.01, `the paused hint shows whole, ${where}`);
        // The activity card may wrap Resume onto its own line; the inline row may not.
        if (!inCard) assert.ok(row.hintBesideResume, `the hint sits beside Resume, ${where}`);
        assert.ok(row.resumeInside, `Resume stays inside the row, ${where}`);
        assert.equal(row.overflow, 0, `the row does not overflow, ${where}`);
        if (inCard) assert.deepEqual(row.textSizes, ['14px'], `the card's rows have the size of its headings, ${where}`);
        if (width === WIDE_WIDTH) {
          assert.ok(row.usageShown && row.usageWhole, `a wide row shows the whole token count, ${where}`);
        } else {
          assert.equal(row.usageShown, false, `a narrow row leaves the token count to the goal dialog, ${where}`);
        }
      }
    }
  }
  for (const [screen, width, pointer] of [['a touch screen wider than 1024px', 1180, 'mobile-pointer'], ['a narrow split with a mouse', 420, '']]) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
    await client.send('Page.navigate', { url });
    await until('typeof window.renderGoalRow === "function"');
    await evaluate(`document.documentElement.className = ${JSON.stringify(pointer)}; document.getElementById('root').style.width = '420px'`);
    await evaluate(`window.renderLongRows('en', ${JSON.stringify(TEST_FONTS[0].family)})`);
    const [, row] = await evaluate('window.measureLongRows()');
    const where = `on ${screen}: ${JSON.stringify(row)}`;
    assert.ok(row.lines >= 2 && row.textWhole && row.rowWhole, `the wait takes several lines and is not cut, ${where}`);
    assert.deepEqual([row.actionsBelow, row.minHeight], [false, '32px'], `the action stays beside the text and the row keeps its height, ${where}`);
  }
  await assertWatchRowsWithMouse(client, evaluate, async () => {
    await client.send('Page.navigate', { url });
    await until('typeof window.renderGoalRow === "function"');
  });
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}
test('a paused goal row shows the whole hint and Resume on a 360-390 px phone, and its token count on a wide row, in every locale and a wide font, and watched pull requests take one line and open in place', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 480_000,
}, async () => {
  const fixture = await createGoalRowFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await assertHintFits(client, fixture.url);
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
