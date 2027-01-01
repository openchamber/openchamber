import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

const SLOT_PX = 64;
const TAIL_INSET_PX = 144;

async function createCardFixture() {
  const fixture = createFixtureDir('activity-card-room');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html class="mobile-pointer"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  const stub = path.join(fixture, 'stub.tsx');
  writeFileSync(stub, `
    import { create } from 'zustand';
    export const useScene = create(() => ({ rows: 5, sessionId: 'ses_b', working: false, question: false, permission: false, inChat: false, hidden: false }));
    export const useShownSession = () => {
      const sessionId = useScene((scene) => scene.sessionId);
      return { session: { sessionId, directory: '/repo' }, early: false };
    };
  `);
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import React from 'react';
    import { flushSync } from 'react-dom';
    import { createRoot } from 'react-dom/client';
    import { ActivityItem, SessionActivity } from '@/components/chat/composer/ui/SessionActivity';
    import { publishComposerInsets, registerComposerInsetReader, registerFloatingPanelClearanceReader } from '@/components/chat/composer/state/composerInsetReaders';
    import { createActivityRow } from '@/components/chat/composer/state/activityRow';
    import { ActivityRowContext } from '@/hooks/useActivityRow';
    import { useChatTimelineScroll } from '@/hooks/useChatTimelineScroll';
    import { FormDockModeContext, resolveFormDockMode } from '@/components/chat/formsInChat';
    import { dict } from '@/lib/i18n/messages/en';
    import { formatTemplate } from '@/lib/i18n/format';
    import { I18nContext } from '@/lib/i18n/react-context';
    import { useScene } from './stub';
    import '@/index.css';

    const i18n = { locale: 'en', direction: 'ltr', locales: ['en'], setLocale() {}, label: (value) => value, t: (key, params) => formatTemplate(dict[key], params) };
    const Rows = () => {
      const rows = useScene((scene) => scene.rows);
      return rows > 0 && (
        <ActivityItem kind="jobs" icon="terminal" label="running" title="Background commands" count={rows}>
          {Array.from({ length: rows }, (_, index) => <div key={index} className="oc-composer-row">command {index}</div>)}
        </ActivityItem>
      );
    };
    const Question = () => {
      const asks = useScene((scene) => scene.question);
      const mode = React.useContext(FormDockModeContext);
      return asks && (
        <ActivityItem kind="question" icon="question" label="Question" attention={mode === 'dock' ? 'asked' : undefined} requestKeys={['asked']}>
          <div style={{ height: 300 }}>question</div>
        </ActivityItem>
      );
    };
    const Permission = () => useScene((scene) => scene.permission) && (
      <ActivityItem kind="permission" icon="shield" label="Permission" attention="allow" requestKeys={['allow']}>
        <div style={{ height: 200 }}>permission</div>
      </ActivityItem>
    );
    const messageListRef = { current: null };
    const SESSIONS = ['ses_a', 'ses_b'];
    const Transcript = ({ sessionId, shown, timeline }) => {
      const scroller = React.useRef(null);
      const footer = React.useRef(null);
      const spacer = React.useRef(null);
      const working = useScene((scene) => scene.working);
      const { registerList, onIsAtEndChange, onListMetricsChange, onTimelineDataChange } = timeline;
      React.useLayoutEffect(() => {
        if (!shown) return;
        const node = scroller.current;
        const below = () => node.scrollHeight - node.clientHeight - node.scrollTop;
        const listeners = new Set();
        const release = registerComposerInsetReader(spacer.current);
        registerList({
          getScrollableNode: () => node,
          getState: () => ({ data: [0], scroll: node.scrollTop, scrollLength: node.clientHeight, contentLength: node.scrollHeight, positionAtIndex: () => 0, sizeAtIndex: () => footer.current.offsetTop }),
          listenTotalSize: (callback) => { listeners.add(callback); return () => listeners.delete(callback); },
          scrollToEnd: () => { node.scrollTop = node.scrollHeight; },
          scrollToOffset: ({ offset }) => { node.scrollTop = offset; },
          scrollToIndex() {},
        }, sessionId);
        let atEnd = true;
        const report = () => {
          const next = below() <= 40;
          if (next !== atEnd) { atEnd = next; onIsAtEndChange(next); }
        };
        node.addEventListener('scroll', report, { passive: true });
        const observer = new ResizeObserver(() => {
          onListMetricsChange({ headerSize: 0, footerSize: footer.current.offsetHeight });
          for (const listener of listeners) listener(0);
          report();
        });
        observer.observe(footer.current);
        observer.observe(footer.current.previousElementSibling);
        return () => {
          observer.disconnect();
          node.removeEventListener('scroll', report);
          release();
          registerList(null, sessionId);
        };
      }, [onIsAtEndChange, onListMetricsChange, onTimelineDataChange, registerList, sessionId, shown]);
      return (
        <div data-scrollbar="chat" data-session={sessionId} ref={scroller} style={{ position: 'absolute', inset: 0, overflowY: 'auto', overflowAnchor: 'none', clipPath: shown ? undefined : 'inset(100%)' }}>
          <div>
            <div>
              {Array.from({ length: 60 }, (_, index) => <p key={index} data-line={index} style={{ height: 24, margin: 0 }}>line {index}</p>)}
              <div data-turn-row="turn" data-reply="" data-streaming-reply={working ? '' : undefined} />
            </div>
            <div ref={footer}>
              <div data-tail-reserve="" ref={spacer} style={{ height: 'max(var(--chat-composer-tail-inset, ${TAIL_INSET_PX}px) + var(--chat-floating-panel-reserve, 0px), var(--chat-activity-card-room, 0px))' }} />
            </div>
          </div>
        </div>
      );
    };
    const activityRow = createActivityRow();
    const App = () => {
      const { sessionId, working, inChat, hidden } = useScene();
      const timeline = useChatTimelineScroll({ currentSessionId: sessionId, currentSessionKey: sessionId, composerOverlayHeight: 0, messageListRef, sessionIsWorking: working });
      window.following = !timeline.userOwnsScroll;
      window.timeline = timeline;
      return (
        <main data-composer-bound="" style={{ position: 'relative', height: '100dvh', display: hidden ? 'none' : undefined }}>
          {SESSIONS.map((id) => <Transcript key={id} sessionId={id} shown={id === sessionId} timeline={timeline} />)}
          <div data-composer-slot="floating" style={{ position: 'absolute', insetInline: 0, bottom: 0, height: ${SLOT_PX} }}>
            <div data-rider="" ref={registerFloatingPanelClearanceReader} />
            <form style={{ position: 'relative', height: '100%' }}><FormDockModeContext.Provider value={resolveFormDockMode(inChat, timeline.showScrollButton)}><SessionActivity enabled><Permission /><Question /><Rows /></SessionActivity></FormDockModeContext.Provider></form>
          </div>
        </main>
      );
    };
    const root = createRoot(document.getElementById('root'));
    const shown = (selector) => document.querySelector('[data-session="' + useScene.getState().sessionId + '"] ' + selector);
    window.scroller = () => document.querySelector('[data-session="' + useScene.getState().sessionId + '"]');
    window.setScene = (scene) => flushSync(() => useScene.setState(scene));
    window.insets = (inset, tailInset) => {
      document.querySelector('[data-composer-slot]').style.height = inset + 'px';
      publishComposerInsets(document.querySelector('main'), { inset, tailInset });
    };
    window.grow = (height) => {
      const block = document.createElement('div');
      block.style.height = height + 'px';
      shown('[data-reply]').replaceChildren(block);
    };
    window.keepLines = (count) => { for (const line of window.scroller().querySelectorAll('[data-line]')) if (Number(line.dataset.line) < 60 - count) line.remove(); };
    window.readUp = (px) => {
      window.scroller().dispatchEvent(new WheelEvent('wheel', { deltaY: -px, bubbles: true }));
      window.scroller().scrollTop -= px;
    };
    flushSync(() => root.render(<I18nContext.Provider value={i18n}><ActivityRowContext.Provider value={activityRow}><App /></ActivityRowContext.Provider></I18nContext.Provider>));
    window.insets(${SLOT_PX}, ${TAIL_INSET_PX});
    window.measure = () => {
      const card = document.querySelector('.oc-activity-card:not([inert])')?.getBoundingClientRect();
      const scroller = window.scroller();
      return {
        lastBottom: Math.max(shown('[data-line="59"]').getBoundingClientRect().bottom, shown('[data-reply]').getBoundingClientRect().bottom),
        cardTop: card?.top ?? null,
        below: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
        pill: document.querySelector('.oc-activity-pill')?.getBoundingClientRect().top ?? null,
        lift: document.querySelector('[data-rider]').style.getPropertyValue('--chat-floating-panel-clearance') || '0px',
        following: window.following,
        button: window.timeline.showScrollButton,
        gap: scroller.firstElementChild.getBoundingClientRect().bottom - shown('[data-tail-reserve]').getBoundingClientRect().bottom,
      };
    };
    const painted = () => new Promise((resolve) => requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = resolve;
      channel.port2.postMessage(0);
    }));
    window.errors = [];
    window.addEventListener('error', (event) => window.errors.push(event.message));
    window.cardOverEndWhile = async (act) => {
      let most = -Infinity;
      await painted();
      act();
      const until = performance.now() + 600;
      while (performance.now() < until) {
        await painted();
        const { lastBottom, cardTop } = window.measure();
        if (cardTop !== null) most = Math.max(most, lastBottom - cardTop);
      }
      return most;
    };
    window.buttonAfterPaint = async (act) => {
      const seen = [];
      act();
      const until = performance.now() + 900;
      while (performance.now() < until) {
        await painted();
        const state = (window.timeline.showScrollButton ? 'button' : 'no button') + (document.querySelector('.oc-activity-card:not([inert])') ? ', open' : ', closed');
        if (state !== seen.at(-1)) seen.push(state);
      }
      return seen;
    };
    window.focusInside = (html) => {
      if (html === null) return window.scroller().focus({ preventScroll: true });
      const holder = document.createElement('div');
      holder.style.position = 'absolute';
      holder.innerHTML = html;
      shown('[data-line="55"]').append(holder);
      holder.firstElementChild.focus({ preventScroll: true });
    };
    window.linePlacesDuring = async (act, ms = 450) => {
      const line = shown('[data-line="50"]');
      const places = [line.getBoundingClientRect().top];
      act();
      const until = performance.now() + ms;
      while (performance.now() < until) {
        await new Promise(requestAnimationFrame);
        const top = line.getBoundingClientRect().top;
        if (top !== places.at(-1)) places.push(top);
      }
      return places;
    };
    window.followedUpTo = async (start) => {
      const top = () => shown('[data-line="50"]').getBoundingClientRect().top;
      for (let height = start; height <= 900; height += 10) {
        const before = top();
        window.grow(height);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (!window.following) return { height, turnsBack: top() > before };
      }
      return null;
    };
    window.toggle = () => document.querySelector('[data-activity-arrow]').click();
    window.fold = () => document.querySelector('.oc-activity-heading').click();
    window.ready = true;
  `);
  return { fixture, ...await serveFixture({ root: fixture, aliases: [{ find: /^(?:\.\.?\/)+column\/useShownSession$/, replacement: stub }] }) };
}

async function assertCardRoom(client, url) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const measure = () => evaluate('window.measure()');
  const act = async (expression) => {
    await evaluate(`void (${expression})`);
    await wait(450);
    return measure();
  };
  const load = async (reducedMotion = false) => {
    await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }] });
    await client.send('Page.navigate', { url });
    const deadline = Date.now() + 60_000;
    while (!await evaluate('window.ready === true')) {
      assert.ok(Date.now() < deadline, 'the fixture loads');
      await wait(50);
    }
    const shown = await act("document.querySelector('[data-session=ses_a]').scrollTop = 200");
    assert.ok(shown.below <= 1 && shown.following, `the chat starts at its end: ${JSON.stringify(shown)}`);
    return shown;
  };
  const places = (expression, ms) => evaluate(`window.linePlacesDuring(() => { ${expression} }, ${ms ?? 450})`);
  const stays = async (expression, what) => {
    const seen = await places(expression);
    assert.equal(seen.length, 1, `a reader further up does not move while ${what}: ${JSON.stringify(seen)}`);
    return measure();
  };
  const clear = (row, where) => {
    const gap = row.cardTop - row.lastBottom;
    assert.ok(row.cardTop !== null && row.below <= 1 && row.following, `the card is open over the end, ${where}: ${JSON.stringify(row)}`);
    assert.ok(gap >= -1 && gap <= 2, `the end of the chat meets the card, ${where}: ${JSON.stringify(row)}`);
  };

  await client.send('Page.enable');
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await client.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });

  for (const reducedMotion of [false, true]) {
    const before = await load(reducedMotion);
    const opened = await act('window.toggle()');
    clear(opened, 'opened');
    assert.deepEqual([opened.pill, opened.lift], [before.pill, '0px'], 'the pill and what floats beside it stay in place');
    clear(await act('window.fold()'), 'folded');
    clear(await act('window.fold()'), 'unfolded');
    clear(await act('window.setScene({ rows: 7 })'), 'grown');
    for (const change of ['window.fold()', 'window.fold()', 'window.setScene({ rows: 5 })', 'window.setScene({ rows: 7 })']) {
      const over = await evaluate(`window.cardOverEndWhile(() => { ${change} })`);
      assert.ok(over <= 2, `the card covers the last line in no painted frame of ${change}: ${over}px`);
    }
    assert.deepEqual(await evaluate('window.errors'), [], 'no observer is left behind while the card changes its height');
    clear(await act('window.insets(152, 144)'), 'above a grown prompt box');
    clear(await act("(document.querySelector('form').style.transform = 'translateY(-90px)', window.insets(140, 132), document.querySelector('form').style.transform = '')"), 'measured while a transform moves the prompt box');
    clear(await act("(document.querySelector('form').style.top = '-90px', window.insets(152, 144), document.querySelector('form').style.top = '')"), 'measured while the prompt box is lifted');
    const lower = await act('window.insets(152, 232)');
    assert.ok(lower.following && lower.lastBottom <= lower.cardTop, 'a longer end of the chat needs less room');
    clear(await act('window.insets(152, 144)'), 'with a shorter end of the chat');
    clear(await act(`window.insets(${SLOT_PX}, ${TAIL_INSET_PX})`), 'above a small prompt box');
    assert.equal((await places('window.toggle()')).length, 2, 'closing moves the text once');
    assert.deepEqual(await measure(), before, 'closing gives the whole room back');
  }

  await load();
  await act(`(Object.assign(document.querySelector('form').style, { position: 'fixed', left: 0, width: '100%', bottom: 0, height: '${SLOT_PX}px' }), window.insets(0, ${TAIL_INSET_PX}))`);
  clear(await act('window.toggle()'), 'with the prompt box pinned outside its slot');
  clear(await act("document.querySelector('form').style.height = '120px'"), 'as the pinned prompt box grows');

  for (const up of [30, 100]) {
    const before = await load();
    await act(`window.readUp(${up})`);
    await stays('window.toggle()', `the card opens, ${up}px up`);
    await stays('window.setScene({ rows: 7 })', `the card grows, ${up}px up`);
    await stays('window.toggle()', `the card closes, ${up}px up`);
    assert.equal((await act("window.timeline.goToBottom('smooth')")).lastBottom, before.lastBottom, `no gap is left at the end, ${up}px up`);
  }

  for (const up of [5, 30, 100, 160]) {
    const before = await load();
    await act('window.toggle()');
    await act(`window.readUp(${up})`);
    const open = await measure();
    await stays('window.fold()', `a section folds, ${up}px up`);
    await stays('window.fold()', `a section opens, ${up}px up`);
    const closed = await stays('window.toggle()', `the card closes, ${up}px up`);
    assert.ok(closed.gap > 0 && !closed.following, `the room under him stays, ${up}px up: ${JSON.stringify(closed)}`);
    assert.equal(closed.button, open.button || closed.gap > 50, `the return button is as before, or leads out of a large gap, ${up}px up`);
    await stays('window.toggle()', `the card opens again, ${up}px up`);
    assert.ok(Math.abs((await measure()).below - open.below) <= 1, `the card gives back the earlier view, ${up}px up`);
    await stays('window.toggle()', `the card closes again, ${up}px up`);
    const filled = await stays('window.grow(40)', `a reply grows into the gap, ${up}px up`);
    assert.ok(Math.abs(closed.gap - filled.gap - 40) <= 1 || filled.gap === 0, `the reply fills the gap, ${up}px up: ${JSON.stringify([closed, filled])}`);
    await act('window.readUp(300)');
    const left = await measure();
    assert.ok(left.gap === 0 && left.button, `scrolling up takes the gap away, ${up}px up: ${JSON.stringify(left)}`);
    const back = await act('window.scroller().scrollTop = 1e6');
    assert.deepEqual([back.lastBottom, back.following], [before.lastBottom, true], `scrolling down reaches the real end, ${up}px up`);
  }

  for (const question of [false, true]) {
    await load();
    await act(question ? 'window.setScene({ question: true, rows: 0 })' : 'window.toggle()');
    await act('window.readUp(15)');
    assert.deepEqual([(await measure()).button, (await measure()).cardTop !== null], [false, true], 'a little above the end the card is open and no button shows');
    const seen = await evaluate('window.buttonAfterPaint(() => window.toggle())');
    assert.deepEqual(seen, ['button, closed'], 'the return button is there from the first frame without the card, and nothing swings');
    const reopened = await stays('window.toggle()', 'the card opens over the gap, 15px up');
    assert.ok(reopened.cardTop !== null, 'the card opened by hand stays open');
    await stays('window.toggle()', 'the card closes again, 15px up');
    const back = await act("window.timeline.goToBottom('instant', { takeViewport: true })");
    assert.deepEqual([back.button, back.gap, back.below <= 1, back.cardTop !== null], [false, 0, true, question], 'the button leads to the real end, where a waiting question opens');
  }

  const calm = await load();
  const gapUnder = async () => {
    await load();
    await act('window.toggle()');
    await act('window.readUp(100)');
    const row = await act('window.toggle()');
    assert.ok(row.gap > 60, `there is a gap: ${JSON.stringify(row)}`);
    return row;
  };
  const press = async (key, windowsVirtualKeyCode, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await client.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode, modifiers });
    await wait(450);
    return measure();
  };
  const atRealEnd = (row, how) => assert.deepEqual([row.lastBottom, row.gap, row.following], [calm.lastBottom, 0, true], `${how} leads to the real end: ${JSON.stringify(row)}`);
  for (const [name, inside] of [['the chat', null], ['a button in it', '<button>copy</button>'], ['a link in it', '<a href="#x">link</a>'], ['a code block that only scrolls sideways', '<div tabindex="0" style="overflow:auto;width:40px;height:30px"><div style="width:400px;height:10px"></div></div>']]) {
    for (const [key, code, modifiers] of [['End', 35, 0], ['ArrowDown', 40, 4]]) {
      await gapUnder();
      await evaluate(`window.focusInside(${JSON.stringify(inside)})`);
      atRealEnd(await press(key, code, modifiers), `${modifiers ? 'Cmd+Down' : key} with the focus on ${name}`);
    }
  }
  for (const [name, inside] of [['a text field', '<textarea>text</textarea>'], ['a box with its own scrolling', '<div tabindex="0" style="overflow-y:auto;width:40px;height:40px"><div style="height:300px"></div></div>']]) {
    const gap = await gapUnder();
    await evaluate(`window.focusInside(${JSON.stringify(inside)})`);
    assert.equal((await press('End', 35)).lastBottom, gap.lastBottom, `End in ${name} leaves the chat alone`);
  }
  for (const [key, code] of [['PageDown', 34], [' ', 32]]) {
    const gap = await gapUnder();
    await evaluate('window.focusInside(null)');
    const after = await press(key, code);
    assert.ok(Math.abs(after.lastBottom - gap.lastBottom) <= 11 && after.gap > 0, `${key} in the gap is an ordinary scroll: ${JSON.stringify([gap, after])}`);
  }
  await gapUnder();
  atRealEnd(await act('window.timeline.scrollToBottomOnSend()'), 'a sent message');

  for (const [change, back] of [["document.querySelector('main').style.fontSize = '150%'", "document.querySelector('main').style.fontSize = ''"], ["document.querySelector('main').style.width = '240px'", "document.querySelector('main').style.width = ''"], ["document.querySelector('main').style.height = '420px'", "document.querySelector('main').style.height = '100dvh'"]]) {
    const gap = await gapUnder();
    for (const step of [change, back]) {
      const row = await act(step);
      assert.ok(row.gap <= gap.gap && (row.button || (row.following && row.gap === 0)), `a new layout widens no gap and leaves a way out of it: ${JSON.stringify([gap, row])}`);
    }
    atRealEnd(await act("window.timeline.goToBottom('instant', { takeViewport: true })"), 'the return button after a new layout');
  }

  for (const up of [4, 30]) {
    await load();
    await act('window.setScene({ rows: 0 })');
    await act(`window.readUp(${up})`);
    await stays('(window.setScene({ question: true }), window.grow(33))', `a question arrives, ${up}px up`);
    const asked = await measure();
    assert.deepEqual([asked.cardTop !== null, asked.button], [true, false], `a question that arrives stays open, ${up}px up`);
    for (const px of [1, 3, 30]) {
      const nudged = await act(`window.readUp(${px})`);
      assert.deepEqual([nudged.cardTop, nudged.button], [asked.cardTop, false], `less than 40px up in all leaves it open, ${up}px up`);
    }
    assert.equal((await act('window.readUp(60)')).cardTop, null, 'it closes once he scrolls up');
  }
  await load();
  await act('window.setScene({ question: true, rows: 1 })');
  await act('window.readUp(30)');
  await stays('window.setScene({ rows: 5 })', 'more commands run beside the question');
  assert.equal((await act('window.readUp(20)')).cardTop, null, 'a card that changes its height does not forget how far he scrolled up');

  await load();
  await act('window.readUp(600)');
  await stays('window.toggle()', 'the card opens');
  await stays('window.fold()', 'a section folds');
  await stays('window.fold()', 'a section opens');
  await stays('window.setScene({ rows: 7 })', 'the card grows');
  await stays('window.setScene({ rows: 5 })', 'the card shrinks');
  await stays('window.toggle()', 'the card closes');
  await stays('window.toggle()', 'the card opens again');
  clear(await act("window.timeline.goToBottom('smooth')"), 'after the return button');
  await act('window.readUp(600)');
  await stays('window.setScene({ rows: 0 })', 'the last command ends');

  const end = await load();
  await act('window.setScene({ question: true, rows: 0 })');
  clear(await measure(), 'for a question');
  const asked = await measure();
  await act('window.readUp(60)');
  const reading = await act('window.readUp(40)');
  assert.deepEqual([reading.cardTop, reading.lastBottom], [null, asked.lastBottom + 100], 'a question that closes for a reader leaves the text where it was scrolled to');
  clear(await act('window.scroller().scrollTop = 1e6'), 'for a question that opens again');
  await act('window.readUp(60)');
  const again = await act('window.readUp(40)');
  await stays("document.querySelector('[data-activity-part=question]').click()", 'the question is opened by hand');
  await stays('window.toggle()', 'the question is closed by hand');
  assert.deepEqual([again.cardTop, (await measure()).cardTop], [null, null], 'the question stays closed for a reader');
  await act('window.setScene({ inChat: true })');
  assert.equal((await act("window.timeline.goToBottom('smooth')")).lastBottom, end.lastBottom, 'a question that moves into the chat leaves no gap');

  await load();
  await act('window.setScene({ question: true, inChat: true, rows: 0 })');
  await act('window.setScene({ permission: true })');
  clear(await measure(), 'for a permission while a question waits in the chat');
  assert.equal((await act('window.setScene({ permission: false })')).lastBottom, end.lastBottom, 'an answered permission leaves no gap');

  await load();
  await act('window.setScene({ question: true, rows: 0 })');
  assert.equal((await act('window.setScene({ inChat: true })')).lastBottom, end.lastBottom, 'an open question that moves into the chat leaves no gap');

  await load();
  await act('window.setScene({ hidden: true })');
  await act('window.setScene({ question: true, rows: 0 })');
  await act('window.setScene({ hidden: false })');
  clear(await act("window.timeline.goToBottom('smooth')"), 'for a card that opened while the chat was hidden');

  await load();
  await act('window.toggle()');
  await act("window.setScene({ sessionId: 'ses_a' })");
  const other = await act('window.scroller().scrollTop = 1e6');
  assert.deepEqual([other.cardTop, other.lastBottom], [null, end.lastBottom], 'another chat ends where it does without the card');

  await load();
  await act('window.setScene({ working: true })');
  const alone = await evaluate('window.followedUpTo(10)');
  assert.ok(alone.height > 400 && !alone.turnsBack, `without the card the follow stops at a tall reply: ${JSON.stringify(alone)}`);
  for (const closes of [false, true]) {
    await load();
    await act('window.setScene({ working: true })');
    await act('window.grow(300)');
    clear(await act('window.toggle()'), 'while a reply comes in');
    clear(await act('window.grow(330)'), 'as the reply grows');
    if (closes) assert.ok((await act('window.toggle()')).following, 'closing keeps the follow');
    const together = await evaluate('window.followedUpTo(340)');
    assert.deepEqual(together, alone, 'the card does not end the follow earlier, and the text does not turn back');
  }

  await load();
  await act('window.setScene({ working: true })');
  await act('window.toggle()');
  const grown = await act('(window.toggle(), window.grow(500))');
  assert.deepEqual([grown.following, grown.below <= 1], [true, true], `a reply that grows as the card closes is followed: ${JSON.stringify(grown)}`);

  await load();
  await act('window.keepLines(25)');
  const short = await measure();
  await act('window.toggle()');
  const lifted = await measure();
  assert.ok(lifted.below <= 1 && lifted.lastBottom < short.lastBottom, `the card scrolls a short chat: ${JSON.stringify(lifted)}`);
  await act('window.readUp(1000)');
  await act('window.toggle()');
  assert.deepEqual([(await measure()).below, (await measure()).lastBottom], [0, short.lastBottom], 'a short chat does not stay scrollable');
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}
test('the end of the chat makes room for the open activity card, and a reader further up stays in place', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 480_000,
}, async () => {
  const fixture = await createCardFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await assertCardRoom(client, fixture.url);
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
