import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

/**
 * A waiting question on a phone. The step dots and copy buttons take 36 px each
 * there and once kept the whole header row, so the title ran down the card one
 * letter per line, and Dismiss and Next sat below the card. A long text also
 * scrolled inside the card without handing the swipe on. This renders the real
 * FormDock and PermissionDock inside a <main> (once without, as in VS Code), in
 * the activity card above the composer and on their own, with only their data
 * hooks stubbed. No action is
 * exercised: nothing is replied, cancelled or allowed; only steps are changed.
 */

const LONG_TITLE = 'Choose how the nightly export should behave when the target folder is missing';
const PHONES = [[412, 915], [360, 740]];
const REPORTED = { locale: 'en', title: 'Questions', questions: 4, inCard: true };
const HEADER_CASES = [
  ...[1, 4, 12].flatMap((questions) => [
    { locale: 'en', title: 'Questions', questions },
    { locale: 'en', title: LONG_TITLE, questions },
  ]),
  { locale: 'en', title: 'Questions', questions: 4, waiting: 2, subagent: true },
  { locale: 'de', title: 'Wie soll sich der nächtliche Export verhalten, wenn der Zielordner fehlt', questions: 4, waiting: 2, subagent: true },
  { locale: 'ar', title: 'كيف يجب أن يتصرف التصدير الليلي عندما يكون المجلد الهدف مفقودا', questions: 4, waiting: 2, subagent: true },
  { locale: 'en', permissions: 1 },
  { locale: 'en', permissions: 4, subagent: true },
  { locale: 'de', permissions: 12, subagent: true },
];
// Buttons in reach as the card opens.
const BUTTON_CASES = [
  { locale: 'en', title: 'Questions', questions: 4, longText: true },
  { locale: 'en', title: 'Questions', questions: 4, notice: true },
  { locale: 'en', title: 'Questions', questions: 1, notice: true, longText: true },
  { locale: 'ar', title: 'أسئلة', questions: 12, notice: true, longText: true },
  { locale: 'en', permissions: 4, longText: true },
];
// Too low to show everything at once: swipes must reach the buttons.
const SWIPE_CASES = [
  [360, 300, { locale: 'en', title: 'Questions', questions: 12, waiting: 2, subagent: true, longText: true, inCard: true }],
  [412, 300, { locale: 'en', title: 'Questions', questions: 4, notice: true, longText: true, inCard: true }],
  [360, 300, { locale: 'en', permissions: 4, longText: true, inCard: true }],
];
// The panel outside the card stays below the chat's top, whatever its header needs.
const PANEL_CASES = [[412, 450], [360, 360]].flatMap(([width, height]) => [4, 12].flatMap((questions) => [false, true].map((full) => (
  [width, height, { locale: 'en', title: 'Questions', questions, longText: true, waiting: full ? 2 : 0, subagent: full, inCard: false }]
))));

async function createQuestionCardFixture() {
  const fixture = createFixtureDir('question-card-header');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  writeFileSync(path.join(fixture, 'stub.ts'), `
    export * from '../../packages/ui/src/sync/sync-context';
    export * from '../../packages/ui/src/sync/session-actions';
    export const useScopedBlockingForms = () => window.data.forms;
    export const useRecoveredQuestions = () => window.data.recovered;
    export const useScopedBlockingPermissions = () => window.data.permissions;
    export const useSessionDirectory = () => '/repo';
    export const useIsRequestFromSubagent = (id) => id === 'ses_child';
    export const useFetchedSessionMessageParts = () => undefined;
    const shown = { session: { sessionId: 'ses_fixture', directory: '/repo' }, early: false };
    export const useShownSession = () => shown;
  `);
  writeFileSync(path.join(fixture, 'directory-stub.ts'), `
    const state = { part: {} };
    const store = { getState: () => state, getInitialState: () => state, subscribe: () => () => {} };
    export const useDirectoryStore = () => store;
    export const useDirectorySync = (select) => select(state);
    export const useSyncDirectory = () => '/repo';
    export const useChildStoreManager = () => undefined;
    export const useSessionMessageLoader = () => undefined;
    export const useSessionMessageLoadState = () => undefined;
  `);
  writeFileSync(path.join(fixture, 'theme-stub.ts'), `
    import { getDefaultTheme } from '@/lib/theme/themes';
    const system = { currentTheme: getDefaultTheme(false) };
    export const useThemeSystem = () => system;
    export const useOptionalThemeSystem = () => system;
  `);
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { FormDock } from '@/components/chat/FormDock';
    import { PermissionDock } from '@/components/chat/PermissionDock';
    import { SessionActivity } from '@/components/chat/composer/ui/SessionActivity';
    import { withActivityRow } from '@/test/withActivityRow';
    import { TooltipProvider } from '@/components/ui/tooltip';
    import { I18nContext } from '@/lib/i18n/react-context';
    import { formatTemplate } from '@/lib/i18n/format';
    import { dict as en } from '@/lib/i18n/messages/en';
    import { dict as de } from '@/lib/i18n/messages/de';
    import { dict as ar } from '@/lib/i18n/messages/ar';
    import '@/index.css';

    const dicts = { en, de, ar };
    const Activity = withActivityRow(SessionActivity);
    const root = createRoot(document.getElementById('root'));
    const options = [{ value: 'a', label: 'First choice' }, { value: 'b', label: 'Second choice' }];
    let revision = 0;
    window.renderCard = ({ locale, title, questions = 0, permissions = 0, waiting = 0, subagent, notice, longText, typed, inCard, noMain }) => {
      const Frame = noMain ? 'div' : 'main';
      const direction = locale === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.dir = direction;
      document.documentElement.lang = locale;
      const sessionID = subagent ? 'ses_child' : 'ses_fixture';
      const description = longText ? 'The nightly export writes one file per team into the target folder. '.repeat(20) : undefined;
      const fields = Array.from({ length: questions }, (_, index) => ({ key: 'f' + index, type: 'string', title: 'Option ' + (index + 1), description, options: typed ? undefined : options }));
      const form = (index) => ({ id: 'frm_' + revision + '_' + index, sessionID, title, fields });
      ++revision;
      window.data = {
        forms: questions && !notice ? Array.from({ length: 1 + waiting }, (_, index) => form(index)) : [],
        recovered: notice ? [{ form: form(0), directory: '/repo', sessionID, toolMessageID: 'msg', evidence: 'deferred-on-send' }] : [],
        permissions: Array.from({ length: permissions }, (_, index) => ({ id: 'per_' + index, sessionID, action: 'shell', resources: ['ls'], metadata: { command: longText ? Array.from({ length: 40 }, (_, line) => 'echo step ' + line).join('\\n') : 'ls' } })),
      };
      const i18n = { locale, direction, locales: [locale], setLocale() {}, label: (value) => value, t: (key, params) => formatTemplate(dicts[locale][key], params) };
      flushSync(() => root.render(
        <I18nContext.Provider key={revision} value={i18n}><TooltipProvider>
          <Frame data-composer-bound={noMain ? '' : undefined} style={{ position: 'fixed', inset: 0 }}><div style={{ position: 'absolute', bottom: 8, left: 12, right: 12 }}>
            <div style={{ position: 'relative', paddingTop: 60 }}>
              <Activity enabled={inCard}>
                <PermissionDock sessionId="ses_fixture" directory="/repo" hidden={false} />
                <FormDock sessionId="ses_fixture" directory="/repo" hidden={false} />
              </Activity>
            </div>
          </div></Frame>
        </TooltipProvider></I18nContext.Provider>));
    };

    const card = () => document.querySelector('.oc-activity-card') ?? document.querySelector('[role=dialog] .oc-glass-popover');
    window.panelTop = () => {
      const toggle = dialog().querySelector('button[aria-expanded]');
      const rect = toggle.getBoundingClientRect();
      return { top: dialog().getBoundingClientRect().top, titleHit: toggle.contains(document.elementFromPoint(rect.left + 20, rect.top + rect.height / 2)) };
    };
    const dialog = () => document.querySelector('[role=dialog]');
    const text = () => dialog().querySelector('.overlay-scrollbar-container');
    const buttonRow = () => text().parentElement.nextElementSibling;
    const within = (rect, bounds) => rect.left >= bounds.left - 0.5 && rect.right <= bounds.right + 0.5;
    window.measureHeader = () => {
      const toggle = dialog().querySelector('button[aria-expanded]');
      const title = toggle.querySelector('.typography-ui-label');
      const bounds = card().getBoundingClientRect();
      const range = document.createRange();
      const broken = [];
      for (const word of title.textContent.matchAll(/\\S+/g)) {
        range.setStart(title.firstChild, word.index);
        range.setEnd(title.firstChild, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) broken.push(word[0]);
      }
      // Everything above the text: the toggle, the step dots and the copy buttons.
      const fold = dialog().querySelector('.oc-activity-fold') ?? text();
      const buttons = [...dialog().querySelectorAll('button')].filter((button) => button !== toggle && !fold.contains(button) && !(buttonRow().contains(button)));
      const rects = buttons.map((button) => button.getBoundingClientRect());
      const titleRect = title.getBoundingClientRect();
      return {
        titleWidth: titleRect.width,
        titleNeeds: title.scrollWidth,
        cardWidth: bounds.width,
        titleInside: within(titleRect, bounds),
        broken,
        tabs: buttons.filter((button) => button.role === 'tab').length,
        copies: buttons.filter((button) => button.role !== 'tab').length,
        smallest: Math.min(...rects.map((rect) => Math.min(rect.width, rect.height))),
        outside: rects.filter((rect) => !within(rect, bounds)).length,
        below: rects.filter((rect) => rect.bottom > Math.min(innerHeight, bounds.bottom) + 0.5).length,
        sameRow: rects.every((rect) => rect.top < toggle.getBoundingClientRect().bottom),
        sideways: card().scrollWidth - card().clientWidth,
      };
    };
    // A button counts as in reach when it is whole inside the card and the screen, and a tap there lands on it.
    window.measureButtons = () => {
      const bounds = card().getBoundingClientRect();
      return [...buttonRow().querySelectorAll('button')].map((button) => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        const inside = rect.top >= Math.max(0, bounds.top) - 0.5 && rect.bottom <= Math.min(innerHeight, bounds.bottom) + 0.5;
        return { label: button.textContent.trim(), inReach: inside && (button.disabled || button.contains(hit)) };
      });
    };
    // Where a finger can start on the text, or else on the title row.
    window.swipeStart = () => {
      const bounds = card().getBoundingClientRect();
      for (const element of [text(), dialog().querySelector('button[aria-expanded]')]) {
        const rect = element.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        for (let y = Math.min(rect.bottom, bounds.bottom, innerHeight) - 4; y > Math.max(rect.top, bounds.top, 0) + 2; y -= 4) {
          if (element.contains(document.elementFromPoint(x, y))) return { x, y };
        }
      }
      return null;
    };
    window.scrollPositions = () => [card(), ...dialog().parentElement.querySelectorAll('*')].map((element) => Math.round(element.scrollTop)).join();
    window.textTop = () => text().scrollTop;
    window.scrollQuestion = (end) => {
      for (let element = text(); element !== dialog().parentElement; element = element.parentElement) element.scrollTop = end ? element.scrollHeight : 0;
    };
    window.press = (name) => {
      const tab = dialog().querySelectorAll('[role=tab]')[Number(name) - 1];
      (tab ?? [...buttonRow().querySelectorAll('button')].find((button) => button.textContent.trim() === name)).click();
    };
    window.measureQuestionTop = () => {
      const label = text().querySelector('.typography-meta');
      const rect = label.getBoundingClientRect();
      return { label: label.textContent, scrolled: text().scrollTop, seen: label.contains(document.elementFromPoint(rect.left + 4, rect.top + rect.height / 2)) };
    };
    // Is the line with the caret on screen and uncovered? The lines here are too short to wrap.
    window.caretLineShows = () => {
      const area = dialog().querySelector('textarea');
      const rect = area.getBoundingClientRect();
      const style = getComputedStyle(area);
      const line = parseFloat(style.lineHeight);
      const at = area.value.slice(0, area.selectionStart).split('\\n').length - 1;
      const y = rect.top + parseFloat(style.paddingTop) + (at + 0.5) * line - area.scrollTop;
      return document.activeElement === area && document.elementFromPoint(rect.left + rect.width / 2, y) === area;
    };
  `);
  const stub = path.join(fixture, 'stub.ts');
  return { fixture, ...await serveFixture({ root: fixture, aliases: [
    { find: /^@\/sync\/sync-context$/, replacement: stub },
    { find: /^@\/sync\/session-actions$/, replacement: stub },
    { find: /^(?:@\/sync|\.)\/directory-sync-hooks$/, replacement: path.join(fixture, 'directory-stub.ts') },
    { find: /^@\/hooks\/useFetchedSessionMessageParts$/, replacement: stub },
    { find: /^@\/contexts\/useThemeSystem$/, replacement: path.join(fixture, 'theme-stub.ts') },
    { find: /^\.\/requestSource$/, replacement: stub },
    { find: /^(?:\.\.\/)+column\/useShownSession$/, replacement: stub },
  ] }) };
}

async function assertCards(client, url) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const open = async (width, height, phone) => {
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: phone ? 5 : 1 });
    await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone });
    await client.send('Page.navigate', { url });
    const deadline = Date.now() + 60_000;
    while (!(await evaluate('typeof window.renderCard === "function"'))) {
      assert.ok(Date.now() < deadline, 'the fixture did not load');
      await wait(50);
    }
    await evaluate(`document.documentElement.classList.toggle('mobile-pointer', ${phone})`);
  };
  // With reduced motion the card and the panel stand in place after two frames.
  const motion = (value) => client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const render = async (spec) => {
    await evaluate(`window.renderCard(${JSON.stringify(spec)})`);
    await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  };

  const resize = (width, height, phone = true) => client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone });
  const touch = (type, x, y) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipeUp = async ({ x, y }) => {
    await touch('touchStart', x, y);
    for (let step = 1; step <= 10; step += 1) {
      await touch('touchMove', x, y - step * 20);
      await wait(16);
    }
    await wait(100);
    await touch('touchEnd', x, y);
    await wait(300);
  };
  const expected = ({ questions = 0, permissions = 0, inCard }) => (questions
    ? { tabs: inCard && questions === 1 ? 0 : questions, copies: 2 }
    : { tabs: permissions > 1 ? permissions : 0, copies: 0 });

  const buttonsInReach = async () => {
    const buttons = await evaluate('window.measureButtons()');
    return buttons.length >= 2 && buttons.every((button) => button.inReach);
  };
  // Swipes until the buttons are in reach or nothing moves any more.
  const swipeToButtons = async (where) => {
    let previous;
    for (let swipe = 0; swipe < 30 && !(await buttonsInReach()); swipe += 1) {
      const start = await evaluate('window.swipeStart()');
      assert.ok(start, `there is somewhere to swipe: ${where}`);
      await swipeUp(start);
      const positions = await evaluate('window.scrollPositions()');
      if (positions === previous) break;
      previous = positions;
    }
    assert.ok(await buttonsInReach(), `swipes reach the buttons: ${where}`);
  };

  await client.send('Page.enable');
  await motion('reduce');

  // The reported case: four questions on a phone.
  for (const [width, height] of PHONES) {
    await open(width, height, true);
    await render(REPORTED);
    const header = await evaluate('window.measureHeader()');
    const where = `four questions at ${width}x${height}: ${JSON.stringify(header)}`;
    assert.deepEqual(header.broken, [], `the title is not broken, ${where}`);
    assert.ok(header.titleNeeds <= header.titleWidth + 1 && header.titleInside, `the title shows whole inside the card, ${where}`);
    assert.deepEqual([header.tabs, header.copies, header.outside, header.below], [4, 2, 0, 0], `the dots and copy buttons are all inside the card, ${where}`);
    const buttons = await evaluate('window.measureButtons()');
    assert.deepEqual(buttons.map((button) => [button.label, button.inReach]), [['Dismiss', true], ['Next', true]], `Dismiss and Next are in reach, ${where}`);
  }

  for (const [width, height] of PHONES) {
    await open(width, height, true);
    for (const spec of HEADER_CASES) {
      for (const inCard of [true, false]) {
        await render({ ...spec, inCard });
        const header = await evaluate('window.measureHeader()');
        const where = `${JSON.stringify({ ...spec, inCard })} at ${width}px: ${JSON.stringify(header)}`;
        assert.deepEqual(header.broken, [], `no word of the title is broken, ${where}`);
        if (inCard) assert.ok(header.titleNeeds <= header.titleWidth + 1, `the title shows whole, ${where}`);
        // Outside the card a long title is cut to one line, and then has most of the card.
        assert.ok(header.titleWidth >= Math.min(header.titleNeeds, header.cardWidth * 0.6) - 1, `the title keeps its row, ${where}`);
        assert.ok(header.titleInside, `the title stays inside the card, ${where}`);
        const { tabs, copies } = expected({ ...spec, inCard });
        assert.deepEqual([header.tabs, header.copies, header.outside], [tabs, copies, 0], `every header button is there, inside the card, ${where}`);
        assert.ok(header.sideways <= 0, `the card does not scroll sideways, ${where}`);
        if (tabs + copies) assert.ok(header.smallest >= 36, `header buttons keep their touch size, ${where}`);
      }
    }
    for (const spec of BUTTON_CASES) {
      await render({ ...spec, inCard: true });
      const buttons = await evaluate('window.measureButtons()');
      const where = `${JSON.stringify(spec)} at ${width}x${height}: ${JSON.stringify(buttons)}`;
      assert.ok(buttons.length >= 2 && buttons.every((button) => button.inReach), `the request's buttons are in reach without scrolling, ${where}`);
    }
  }

  await motion('no-preference');
  for (const [width, height, spec] of SWIPE_CASES) {
    await open(width, height, true);
    await render(spec);
    await wait(300);
    await swipeToButtons(`${JSON.stringify(spec)} at ${width}x${height}`);
  }

  await motion('reduce');
  for (const [width, height, spec] of PANEL_CASES) {
    await open(width, height, true);
    await render(spec);
    const where = `${JSON.stringify(spec)} at ${width}x${height}`;
    const panel = await evaluate('window.panelTop()');
    assert.ok(panel.top >= 0 && panel.titleHit, `the panel and its title stay below the chat's top, ${where}: ${JSON.stringify(panel)}`);
    await swipeToButtons(where);
  }

  // VS Code's webview has no <main>: the chat's own bound keeps the panel on screen.
  await open(380, 450, false);
  await render({ ...REPORTED, questions: 12, waiting: 2, subagent: true, longText: true, inCard: false, noMain: true });
  await wait(300); // the app marks a narrow window as a phone after the first render
  const unframed = await evaluate('window.panelTop()');
  assert.ok(unframed.top >= 0 && unframed.titleHit, `without a <main> the panel and its collapse button stay on screen: ${JSON.stringify(unframed)}`);

  // On a tall screen a long question's text takes at most half of it in the panel.
  await open(412, 915, true);
  await render({ ...REPORTED, longText: true, inCard: false });
  const textHeight = await evaluate(`document.querySelector('[role=dialog] .overlay-scrollbar-container').getBoundingClientRect().height`);
  assert.ok(textHeight > 300 && textHeight <= 915 / 2 + 0.5, `the panel's long text is at most half the screen high: ${textHeight}`);

  // On a very low screen the header fills the request: nothing is scrolled at first, and a new step shows its first line.
  for (const inCard of [true, false]) {
    await open(360, 300, true);
    await render({ ...REPORTED, questions: 12, waiting: 2, subagent: true, longText: true, inCard });
    assert.ok(!/[1-9]/.test(await evaluate('window.scrollPositions()')), 'nothing is scrolled as the question opens');
    for (const [name, label] of [['4', 'Option 4'], ['Back', 'Option 3']]) {
      await evaluate(`window.press(${JSON.stringify(name)})`);
      await wait(100);
      const top = await evaluate('window.measureQuestionTop()');
      assert.deepEqual([top.label, top.seen], [label, true], `${name} shows the next question's first line, inCard ${inCard}: ${JSON.stringify(top)}`);
      await evaluate('window.scrollQuestion(true)');
    }
  }

  // A low desktop window: where even the text's floor does not fit, the wheel reaches the panel's buttons.
  // Wider than 1024 px, so that no phone rule of mobile.css makes the panel scroll for it.
  await open(1280, 200, false);
  await render({ ...REPORTED, longText: true, inCard: false });
  const header = await evaluate(`(() => { const rect = document.querySelector('[role=dialog] button[aria-expanded]').getBoundingClientRect(); return { x: rect.left + 20, y: rect.top + rect.height / 2 }; })()`);
  assert.ok(!(await buttonsInReach()), 'the desktop window is too low to show the buttons at first');
  for (let turn = 0; turn < 5 && !(await buttonsInReach()); turn += 1) {
    await client.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...header, deltaX: 0, deltaY: 100 });
    await wait(300);
  }
  assert.ok(await buttonsInReach(), 'the wheel reaches the buttons of a low panel');

  // The keyboard takes the lower half of the screen while the answer box has focus.
  // Without field-sizing, upstream's growth can leave the caret out of sight as lines are added.
  const sizesItself = await evaluate(`CSS.supports('field-sizing', 'content')`);
  for (const inCard of [true, false]) {
    await open(412, 915, true);
    await render({ ...REPORTED, longText: true, typed: true, inCard });
    await wait(300);
    await evaluate(`document.querySelector('[role=dialog] textarea').focus()`);
    await resize(412, 450);
    await wait(600);
    assert.ok(await evaluate('window.caretLineShows()'), `the focused answer box shows above the keyboard, inCard ${inCard}`);
    for (let line = 1; line <= 3; line += 1) {
      await client.send('Input.insertText', { text: `\nline ${line}` });
      await wait(150);
      if (sizesItself) assert.ok(await evaluate('window.caretLineShows()'), `new line ${line} of the answer shows, inCard ${inCard}`);
    }
    await evaluate(`(() => { const area = document.querySelector('[role=dialog] textarea'); const at = area.value.indexOf('\\n'); area.setSelectionRange(at, at); })()`);
    await client.send('Input.insertText', { text: Array.from({ length: 18 }, (_, line) => `\npasted ${line + 1}`).join('') });
    await wait(300);
    if (sizesItself) assert.ok(await evaluate('window.caretLineShows()'), `the end of 18 lines pasted into the answer shows, inCard ${inCard}`);
    // Reading the question again, then a little more room: the text stays where it was put.
    await evaluate('window.scrollQuestion(false)');
    await resize(412, 472);
    await wait(600);
    assert.equal(await evaluate('window.textTop()'), 0, `the text does not jump back to the answer box, inCard ${inCard}`);
  }

  const hidden = [];
  for (const inCard of [true, false]) {
    for (const heights of [[560], [800, 700, 620, 560]]) {
      await open(412, 915, true);
      await render({ ...REPORTED, longText: true, typed: true, inCard });
      await wait(300);
      await evaluate(`document.querySelector('[role=dialog] textarea').focus()`);
      await wait(300);
      assert.ok(await evaluate('window.caretLineShows()'), `the answer box is in view as it takes focus, inCard ${inCard}`);
      for (const height of heights) {
        await resize(412, height);
        await wait(150);
        if (!(await evaluate('window.caretLineShows()'))) hidden.push(`inCard ${inCard}, ${heights.length} step(s), at ${height}`);
      }
      const bottom = await evaluate(`document.querySelector('[role=dialog] .overlay-scrollbar-container').getBoundingClientRect().bottom`);
      assert.ok(bottom - 8 > 320, `the keyboard leaves a tall phone more than 320 px of room, inCard ${inCard}: ${bottom}`);
    }
  }
  assert.deepEqual(hidden, [], 'the focused answer box stays in view as the keyboard opens on a tall phone');

  await open(412, 915, true);
  await render({ ...REPORTED, longText: true, typed: true, inCard: true });
  await wait(300);
  await evaluate(`document.querySelector('[role=dialog] textarea').focus()`);
  await wait(300);
  for (const height of [450, 300, 220]) {
    await resize(412, height);
    await wait(150);
  }
  assert.ok(await evaluate('window.caretLineShows()'), 'the answer box stays in view when the card shrinks around the text');

  const pulled = [];
  for (const inCard of [true, false]) {
    for (const [from, to] of [[560, 500], [300, 220]]) {
      await open(412, 915, true);
      await render({ ...REPORTED, longText: true, typed: true, inCard });
      await wait(300);
      await evaluate(`document.querySelector('[role=dialog] textarea').focus()`);
      await wait(300);
      await resize(412, from);
      await wait(600);
      await evaluate('window.scrollQuestion(false)');
      await wait(300);
      assert.ok(await evaluate(`document.activeElement.tagName === 'TEXTAREA' && !window.caretLineShows()`), `the focused box is scrolled out of view, inCard ${inCard} at ${from}`);
      await resize(412, to);
      await wait(600);
      const top = await evaluate('window.textTop()');
      if (top !== 0) pulled.push(`inCard ${inCard}, ${from} to ${to}: scrolled to ${top}`);
    }
  }
  assert.deepEqual(pulled, [], 'a reader who scrolled away from the box is not pulled back as the card gets lower');

  // With room for both, the controls stay beside the title.
  await open(1280, 800, false);
  for (const inCard of [true, false]) {
    await render({ ...REPORTED, inCard });
    const header = await evaluate('window.measureHeader()');
    assert.ok(header.sameRow, `a wide card keeps one header row: ${JSON.stringify(header)}`);
  }
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}
test('a waiting question on a phone keeps its title readable and its buttons in reach', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 240_000,
}, async () => {
  const fixture = await createQuestionCardFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await assertCards(client, fixture.url);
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
