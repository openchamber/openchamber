import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

const FIRST_SEED = Number(process.env.OPENCHAMBER_CARD_ROOM_SEED ?? 1);
const SEQUENCES = Number(process.env.OPENCHAMBER_CARD_ROOM_SEQUENCES ?? 21);
const STEPS = Number(process.env.OPENCHAMBER_CARD_ROOM_STEPS ?? 30);

const PAGE = `
  import React from 'react';
  import { flushSync } from 'react-dom';
  import { createRoot } from 'react-dom/client';
  import { ActivityItem, SessionActivity } from '@/components/chat/composer/ui/SessionActivity';
  import { publishComposerInsets, publishFloatingPanelClearance, registerComposerInsetReader, withdrawFloatingPanelClearance } from '@/components/chat/composer/state/composerInsetReaders';
  import { createActivityRow } from '@/components/chat/composer/state/activityRow';
  import { TranscriptList } from '@/components/chat/engine/transcriptList';
  import { ActivityRowContext } from '@/hooks/useActivityRow';
  import { useChatTimelineScroll } from '@/hooks/useChatTimelineScroll';
  import { useTranscriptTopEdgeHold } from '@/hooks/useTranscriptTopEdgeHold';
  import { FormDockModeContext, resolveFormDockMode } from '@/components/chat/formsInChat';
  import { dict } from '@/lib/i18n/messages/en';
  import { formatTemplate } from '@/lib/i18n/format';
  import { I18nContext } from '@/lib/i18n/react-context';
  import { dispatchRowExpand } from '@/components/chat/lib/scroll/timelineScrollIntent';
  import { useScene } from './stub';
  import '@/index.css';

  const i18n = { locale: 'en', direction: 'ltr', locales: ['en'], setLocale() {}, label: (value) => value, t: (key, params) => formatTemplate(dict[key], params) };
  const SESSIONS = ['ses_a', 'ses_b'];
  const SLOT = 64;
  const TAIL = 144;
  const SLACK = 10;
  const WORDS = 'the room below the last line stays while nothing moves above it '.split(' ');

  const Jobs = () => {
    const jobs = useScene((scene) => scene.jobs);
    return jobs > 0 && (
      <ActivityItem kind="jobs" icon="terminal" label="running" title="Background commands" count={jobs}>
        {Array.from({ length: jobs }, (_, index) => <div key={index} className="oc-composer-row">command {index}</div>)}
      </ActivityItem>
    );
  };
  const Question = () => {
    const question = useScene((scene) => scene.question);
    const mode = React.useContext(FormDockModeContext);
    return question > 0 && (
      <ActivityItem kind="question" icon="question" label="Question" attention={mode === 'dock' ? 'asked' + question : undefined} requestKeys={['asked' + question]}>
        <div style={{ height: 260 }}>question</div>
      </ActivityItem>
    );
  };
  const Permission = () => {
    const permission = useScene((scene) => scene.permission);
    return permission > 0 && (
      <ActivityItem kind="permission" icon="shield" label="Permission" attention={'allow' + permission} requestKeys={['allow' + permission]}>
        <div style={{ height: 180 }}>permission</div>
      </ActivityItem>
    );
  };

  let born = 0;
  const newRow = (words, extra = 8) => { born += 1; return { kind: 'ungrouped', key: 'row' + born, entry: {}, words, extra }; };
  const transcripts = Object.fromEntries(SESSIONS.map((id) => [id, { rows: Array.from({ length: id === 'ses_a' ? 2 : 30 }, (_, index) => newRow(20 + (index * 37) % 90)), list: null }]));
  const fill = (slot) => {
    const { words, extra, key } = slot.row;
    const text = document.createElement('p');
    text.style.margin = '0 16px';
    text.textContent = Array.from({ length: words }, (_, index) => WORDS[index % WORDS.length]).join(' ');
    const block = document.createElement('div');
    block.style.height = extra + 'px';
    const turn = document.createElement('div');
    turn.dataset.messageId = key;
    turn.dataset.turnRow = 'turn';
    const reply = document.createElement('div');
    reply.dataset.reply = '';
    reply.append(text, block);
    turn.append(reply);
    slot.node.replaceChildren(turn);
  };
  const markReply = () => {
    for (const node of document.querySelectorAll('[data-streaming-reply]')) node.removeAttribute('data-streaming-reply');
    if (!useScene.getState().working) return;
    const replies = shownScroller().querySelectorAll('[data-reply]');
    replies[replies.length - 1]?.setAttribute('data-streaming-reply', '');
  };

  const Transcript = ({ sessionId, shown, timeline, handles }) => {
    const scroller = React.useRef(null), header = React.useRef(null), list = React.useRef(null), footer = React.useRef(null), spacer = React.useRef(null);
    const released = React.useRef(false), ahead = React.useRef(false);
    released.current = timeline.userOwnsScroll;
    React.useLayoutEffect(() => { ahead.current = false; }, [timeline.userOwnsScroll]);
    const { registerList, onIsAtEndChange, onListMetricsChange, onTimelineDataChange } = timeline;
    const calls = React.useRef({});
    calls.current = { onIsAtEndChange, onListMetricsChange, onTimelineDataChange };
    React.useLayoutEffect(() => {
      if (!shown) return;
      const transcript = transcripts[sessionId];
      const totals = transcript.totals ??= new Set();
      const engine = transcript.list ??= new TranscriptList({
        scroller: scroller.current, list: list.current, header: header.current, footer: footer.current, memoryScope: sessionId,
        renderer: { build: fill, update: fill, release: (slot) => slot.node.replaceChildren(), commit: markReply },
        sizeAnchoring: () => transcript.anchoring(),
        onTotalSize: () => { for (const listener of totals) listener(0); },
        onIsAtEndChange: (atEnd) => calls.current.onIsAtEndChange(atEnd),
        onMetricsChange: (metrics) => calls.current.onListMetricsChange(metrics),
        sizeMetrics: () => ({ showReasoningTraces: false, collapsibleThinkingBlocks: false, collapsibleUserMessages: false }),
        touchLayout: () => useScene.getState().touch,
      });
      transcript.anchoring = () => released.current || ahead.current;
      const release = registerComposerInsetReader(spacer.current);
      const handle = {
        getState: () => engine.getState(),
        listenTotalSize: (callback) => { totals.add(callback); return () => totals.delete(callback); },
        getScrollableNode: () => scroller.current,
        rows: () => engine.rows,
        resumeEnd: () => { ahead.current = false; },
        releaseEnd: () => { if (released.current || ahead.current) return; ahead.current = true; engine.takeAnchor(); },
        keepPlace: () => { engine.anchorNode(null); engine.reportAtEnd(); },
        anchorNode: (node) => engine.anchorNode(node),
        scrollToEnd: (options) => engine.scrollToEnd(options?.animated === true),
        scrollToOffset: ({ offset, animated }) => engine.scrollToOffset(offset, animated === true),
        scrollToIndex: ({ index, ...options }) => engine.scrollToIndex(index, options),
      };
      handles.current = {
        alignViewportAnchor: (anchor) => {
          const index = transcript.rows.findIndex((row) => row.key === anchor.messageId);
          if (index < 0) return 'missing';
          const carrier = engine.ensureBuilt(index);
          const delta = carrier.getBoundingClientRect().top - scroller.current.getBoundingClientRect().top - anchor.offsetTop;
          if (Math.abs(delta) <= 0.5) { engine.anchorNode(carrier); return 'aligned'; }
          const before = scroller.current.scrollTop;
          scroller.current.scrollTop += delta;
          engine.anchorNode(carrier);
          return Math.abs(scroller.current.scrollTop - before) < 0.5 ? 'aligned' : 'moved';
        },
      };
      engine.setRows(transcript.rows, undefined);
      engine.connect();
      registerList(handle, sessionId);
      return () => { engine.disconnect(); release(); registerList(null, sessionId); };
    }, [handles, registerList, sessionId, shown]);
    return (
      <div data-scrollbar="chat" data-session={sessionId} ref={scroller} tabIndex={0} style={{ position: 'absolute', inset: 0, overflowY: 'auto', overflowAnchor: 'none', clipPath: shown ? undefined : 'inset(100%)' }}>
        <div className="oc-transcript-content">
          <div ref={header}><div style={{ height: 48 }} /></div>
          <div ref={list} />
          <div ref={footer} data-list-row="footer">
            <div data-tail-reserve="" ref={spacer} style={{ height: 'max(var(--chat-composer-tail-inset, 144px) + var(--chat-floating-panel-reserve, 0px), var(--chat-activity-card-room, 0px))' }} />
          </div>
        </div>
      </div>
    );
  };

  let errors = [];
  window.addEventListener('error', (event) => errors.push(event.message));
  const activityRow = createActivityRow();
  const App = () => {
    const { sessionId, working, inChat, strip, tall, wide, scale } = useScene();
    const handles = React.useRef(null);
    const timeline = useChatTimelineScroll({ currentSessionId: sessionId, currentSessionKey: sessionId, composerOverlayHeight: 0, messageListRef: handles, sessionIsWorking: working });
    useTranscriptTopEdgeHold(timeline.scrollNode, timeline.isPinned && !timeline.userOwnsScroll);
    React.useLayoutEffect(markReply, [working, sessionId]);
    window.timeline = timeline;
    return (
      <main data-composer-bound="" style={{ position: 'relative', display: 'flex', flexDirection: 'column', fontSize: 16 * scale, lineHeight: 1.5, width: wide ? 620 : 375, height: tall ? 800 : 620 }}>
        {strip ? <div style={{ height: 36 }} /> : null}
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          {SESSIONS.map((id) => <Transcript key={id} sessionId={id} shown={id === sessionId} timeline={timeline} handles={handles} />)}
        </div>
        <div data-composer-slot="floating" style={{ position: 'absolute', insetInline: 0, bottom: 0, height: SLOT }}>
          <form style={{ position: 'relative', height: '100%' }}>
            <FormDockModeContext.Provider value={resolveFormDockMode(inChat, timeline.showScrollButton)}>
              <SessionActivity enabled><Permission /><Question /><Jobs /></SessionActivity>
            </FormDockModeContext.Provider>
          </form>
        </div>
      </main>
    );
  };

  const shownScroller = () => document.querySelector('[data-session="' + useScene.getState().sessionId + '"]');
  const scene = (next) => flushSync(() => useScene.setState(next));
  const frame = () => new Promise(requestAnimationFrame);
  const painted = () => new Promise((resolve) => requestAnimationFrame(() => {
    const channel = new MessageChannel();
    channel.port1.onmessage = resolve;
    channel.port2.postMessage(0);
  }));
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const current = () => transcripts[useScene.getState().sessionId];
  const setRows = (rows) => { current().rows = rows; current().list.setRows(rows, undefined); window.timeline.onTimelineDataChange(); };
  const grow = (row, px) => {
    row.extra = Math.max(0, row.extra + px);
    const block = current().list.nodeForKey(row.key)?.querySelector('[data-reply] > div');
    if (block) block.style.height = row.extra + 'px';
  };
  const gapIn = (scroller) => scroller.firstElementChild.getBoundingClientRect().bottom - scroller.querySelector('[data-tail-reserve]').getBoundingClientRect().bottom;
  const openCard = () => document.querySelector('.oc-activity-card:not([inert])');
  const spacerHeight = () => shownScroller().querySelector('[data-tail-reserve]').getBoundingClientRect().height;
  const look = () => {
    const scroller = shownScroller();
    const gap = gapIn(scroller);
    const end = scroller.scrollHeight - scroller.clientHeight;
    return {
      top: scroller.scrollTop, below: end - scroller.scrollTop, gap, needs: scroller.scrollTop > 0 ? Math.max(0, scroller.scrollTop - (end - gap)) : 0,
      spacer: spacerHeight(), released: window.timeline.userOwnsScroll, button: window.timeline.showScrollButton, card: Boolean(openCard()),
      question: useScene.getState().question > 0, end,
    };
  };

  const wheel = (px) => shownScroller().dispatchEvent(new WheelEvent('wheel', { deltaY: px, bubbles: true }));
  const scrollUp = (px) => { wheel(-px); shownScroller().scrollTop -= px; };
  const scrollDown = (px) => { wheel(px); shownScroller().scrollTop += px; };
  const rowAbove = () => {
    const view = shownScroller().getBoundingClientRect().top;
    return current().rows.findLast((row) => {
      const box = current().list.nodeForKey(row.key)?.parentElement;
      return box?.hasAttribute('data-row-built') && box.getBoundingClientRect().bottom < view - 40;
    });
  };
  const lastRow = () => current().rows.at(-1);
  const foldRow = () => { const row = current().rows.findLast((candidate) => candidate.opened); const px = row?.opened ?? 0; if (row) { grow(row, -px); row.opened = 0; } return px; };
  const toggleCard = () => document.querySelector('[data-activity-arrow]')?.click();
  const toggleSection = () => openCard()?.querySelector('.oc-activity-heading')?.click();
  const keyboard = async (open) => {
    const scroller = shownScroller();
    if (open) { window.dispatchEvent(new CustomEvent('oc:keyboard-anim', { detail: { phase: 'show', slide: 280, durationMs: 60 } })); scroller.style.paddingBottom = '280px'; }
    else window.dispatchEvent(new CustomEvent('oc:keyboard-anim', { detail: { phase: 'hide', slide: 280, durationMs: 60 } }));
    return () => { if (!open) scroller.style.paddingBottom = ''; window.dispatchEvent(new CustomEvent('oc:keyboard-settled', { detail: { open } })); };
  };

  // 'still': nothing a reader sees may move. 'moves': his own scroll moves it by exactly that much.
  // 'end': leads to the real end. 'free': the text may move, as it does without the card.
  const ACTIONS = {
    up: { weight: 9, kind: 'moves', run: (r) => { const px = r(4) ? 10 + r(120) : 150 + r(400); scrollUp(px); return px; } },
    upABit: { weight: 4, kind: 'moves', run: (r) => { const px = 5 + r(r(2) ? 40 : 260); scrollUp(px); return px; } },
    near: { weight: 0, kind: 'down', run: (r) => { const px = Math.max(0, Math.round(look().below) - 5 - r(300)); scrollDown(px); return px; } },
    down: { weight: 7, kind: 'down', run: (r) => { const px = r(3) ? 10 + r(120) : 2000; scrollDown(px); return px; } },
    coast: { weight: 5, kind: 'moves', run: async (r, sofar) => {
      const order = r(4), at = 2 + r(5), by = 30 + r(200);
      scene({ touch: true });
      for (let index = 0; index < 9; index += 1) {
        await frame();
        wheel(-1);
        const row = index === at ? rowAbove() : undefined;
        if (row && order === 0) grow(row, by);
        shownScroller().scrollTop -= 9;
        sofar(9);
        if (row && order === 1) grow(row, by);
        if (index === at && order === 2) toggleCard();
      }
      await pause(200);
      scene({ touch: false });
      return 81;
    } },
    upAsAboveGrows: { weight: 6, kind: 'moves', run: async (r) => {
      const px = 10 + r(90), by = 30 + r(200), row = rowAbove();
      // After a paint, the growth comes between his scroll and that scroll's event.
      await (r(2) ? painted() : frame());
      if (r(2)) { if (row) grow(row, by); scrollUp(px); } else { scrollUp(px); if (row) grow(row, by); }
      return px;
    } },
    card: { weight: 16, kind: 'still', card: true, run: toggleCard },
    cardTwice: { weight: 4, kind: 'still', card: true, run: async (r) => { toggleCard(); if (r(2)) await pause(r(120)); toggleCard(); } },
    section: { weight: 9, kind: 'still', card: true, run: toggleSection },
    jobs: { weight: 6, kind: 'still', card: true, run: (r) => scene({ jobs: [0, 1, 3, 5, 7][r(5)] }) },
    asks: { weight: 5, kind: 'still', card: true, run: () => scene({ question: useScene.getState().question + 1 }) },
    asksWithRow: { weight: 4, kind: 'still', card: true, run: () => { scene({ question: useScene.getState().question + 1 }); setRows([...current().rows, newRow(3, 10)]); } },
    answered: { weight: 4, kind: 'still', card: true, run: () => scene({ question: 0 }) },
    permission: { weight: 4, kind: 'still', card: true, run: () => scene({ permission: useScene.getState().permission ? 0 : Date.now() }) },
    inChat: { weight: 2, kind: 'still', card: true, run: () => scene({ inChat: !useScene.getState().inChat }) },
    closesAsBelowGrows: { weight: 6, kind: 'still', card: true, run: (r) => { toggleCard(); grow(lastRow(), 10 + r(200)); } },
    closesAsAboveGrows: { weight: 6, kind: 'still', card: true, run: (r) => { const row = rowAbove(); toggleCard(); if (row) grow(row, 10 + r(200)); } },
    closesAsRowArrives: { weight: 4, kind: 'still', card: true, run: (r) => { toggleCard(); setRows([...current().rows, newRow(5 + r(60))]); } },
    growsBelow: { weight: 7, kind: 'still', run: (r) => grow(lastRow(), 5 + r(r(2) ? 60 : 400)) },
    growsToEndAndOn: { weight: 3, kind: 'still', run: async () => { grow(lastRow(), look().needs); await painted(); await painted(); grow(lastRow(), 60); } },
    growsAbove: { weight: 7, kind: 'still', run: (r) => { const row = rowAbove(); if (row) grow(row, 10 + r(300)); } },
    shrinksAbove: { weight: 3, kind: 'still', run: (r) => { const row = rowAbove(); if (row) grow(row, -r(300)); } },
    rowArrives: { weight: 5, kind: 'still', run: (r) => setRows([...current().rows, newRow(5 + r(60), r(2) ? 0 : r(200))]) },
    history: { weight: 2, kind: 'still', run: (r) => setRows([...Array.from({ length: 1 + r(4) }, () => newRow(20 + r(90))), ...current().rows]) },
    // The second growth comes between the list's own scroll and that scroll's event.
    growsAboveTwice: { weight: 4, kind: 'still', run: async (r) => { const row = rowAbove(); if (row) { grow(row, 10 + r(200)); await painted(); grow(row, 10 + r(200)); } } },
    lastEndsAsRowShrinks: { weight: 5, kind: 'still', card: true, run: () => { grow(lastRow(), -8); shownScroller().getBoundingClientRect(); look(); scene({ jobs: 0 }); } },
    opensRow: { weight: 4, kind: 'free', run: (r) => { const row = lastRow(); if (row.opened) return; row.opened = 60 + r(300); dispatchRowExpand(current().list.nodeForKey(row.key)); grow(row, row.opened); } },
    foldsRow: { weight: 3, kind: 'free', run: () => foldRow() },
    foldsRowAndCard: { weight: 4, kind: 'free', card: true, run: () => { const px = foldRow(); toggleCard(); return px; } },
    reverts: { weight: 3, kind: 'free', run: (r) => setRows(current().rows.slice(0, Math.max(2, current().rows.length - 1 - r(3)))) },
    // The list takes a scroll by 1px right after its own for that one.
    nudges: { weight: 5, kind: 'moves', run: async (r) => { let px = 0; for (let index = 0; index < 3; index += 1) { const by = 2 + r(3); scrollUp(by); px += by; await painted(); } return px; } },
    leavesAndReturns: { weight: 4, kind: 'back', run: async (r) => {
      const { sessionId } = useScene.getState();
      const row = lastRow();
      scene({ sessionId: SESSIONS.find((id) => id !== sessionId) });
      await pause(200);
      const reply = r(3) ? 500 + r(300) : 0;
      row.extra += reply;
      transcripts[sessionId].list.nodeForKey(row.key).querySelector('[data-reply] > div').style.height = row.extra + 'px';
      scene({ sessionId });
      await pause(650);
      return reply;
    } },
    tap: { weight: 3, kind: 'still', run: () => { shownScroller().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); } },
    shrinksBelow: { weight: 3, kind: 'free', run: (r) => grow(lastRow(), -(10 + r(200))) },
    composer: { weight: 4, kind: 'free', run: (r) => { const height = 64 + 22 * r(4); document.querySelector('[data-composer-slot]').style.height = height + 'px'; publishComposerInsets(document.querySelector('main'), { inset: height, tailInset: height + 80 }); } },
    keyboard: { weight: 4, kind: 'free', run: async (r) => {
      const settle = await keyboard(!shownScroller().style.paddingBottom);
      if (r(2)) {
        if (r(2)) { await painted(); await painted(); }
        toggleCard();
      }
      await pause(90);
      settle();
    } },
    dock: { weight: 4, kind: 'free', run: async (r) => {
      const column = document.querySelector('main');
      publishFloatingPanelClearance(column, { clearance: 200, tailReserve: 200 });
      await painted();
      if (r(2)) { scrollUp(r(150)); await painted(); }
      withdrawFloatingPanelClearance(column);
    } },
    strip: { weight: 2, kind: 'free', run: () => scene({ strip: !useScene.getState().strip }) },
    turns: { weight: 3, kind: 'free', run: (r) => scene(r(3) === 0 ? { scale: [1, 1.25, 0.9][r(3)] } : r(2) ? { wide: !useScene.getState().wide } : { tall: !useScene.getState().tall }) },
    works: { weight: 3, kind: 'still', run: () => scene({ working: !useScene.getState().working }) },
    writes: { weight: 3, kind: 'still', run: async (r) => { scene({ working: true }); for (let index = 0; index < 12; index += 1) { await frame(); grow(lastRow(), 4 + r(20)); } } },
    button: { weight: 4, kind: 'end', run: () => window.timeline.goToBottom(['instant', 'smooth'][Math.random() < 0.5 ? 0 : 1], { takeViewport: true }) },
    send: { weight: 3, kind: 'end', run: (r) => { setRows([...current().rows, newRow(4 + r(30))]); window.timeline.scrollToBottomOnSend(); } },
    endKey: { weight: 3, kind: 'end', run: () => {
      const scroller = shownScroller();
      if (scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))) scroller.scrollTop = scroller.scrollHeight;
    } },
    leaves: { weight: 4, kind: 'enters', run: async () => {
      scene({ sessionId: SESSIONS.find((id) => id !== useScene.getState().sessionId) });
      // The remembered place is asserted for 30 still frames.
      await pause(650);
    } },
  };
  const WEIGHTED = Object.entries(ACTIONS).flatMap(([name, action]) => Array(action.weight).fill(name));
  const SHRINKS = ['card', 'card', 'section', 'jobs', 'answered', 'closesAsBelowGrows', 'closesAsAboveGrows', 'closesAsRowArrives', 'lastEndsAsRowShrinks', 'keyboard'];
  const IN_A_GAP = ['growsBelow', 'growsToEndAndOn', 'growsAbove', 'growsAboveTwice', 'growsAboveTwice', 'upABit', 'coast', 'upAsAboveGrows', 'card', 'section', 'asks', 'rowArrives', 'keyboard', 'turns', 'down', 'endKey', 'leaves', 'send', 'button', 'lastEndsAsRowShrinks', 'foldsRow', 'reverts', 'nudges', 'leavesAndReturns', 'leavesAndReturns'];
  // Each seed starts with one of these and plays on at random. The numbers answer the action's own draws.
  const UP_A_BIT = ['upABit', 0, 45];
  const OPENINGS = [
    [['card'], ['tap'], ['card']],
    [['card'], ['upABit', 1, 12], ['section']],
    [['card'], UP_A_BIT, ['card'], ['growsAboveTwice', 100, 100], ['endKey']],
    [['dock', 1, 60], ['button'], ['card'], ['asks'], UP_A_BIT, ['answered'], ['lastEndsAsRowShrinks']],
    [['leaves'], ['turns', 1, 0], ['card'], ['up', 0, 350], ['card']],
    [['keyboard', 0], ['card'], ['asks'], ['keyboard', 1, 1]],
    [['card'], UP_A_BIT, ['card'], ['turns', 1, 1], ['growsBelow', 0, 60], ['card']],
    [['card'], UP_A_BIT, ['coast', 2, 3, 0], ['lastEndsAsRowShrinks'], ['upABit', 1, 4]],
    [['keyboard', 0], ['card'], UP_A_BIT, ['card'], ['keyboard', 0], ['send'], ['jobs', 0], ['asks'], ['keyboard', 0], UP_A_BIT, ['answered'], ['keyboard', 0]],
    [['card'], ['closesAsBelowGrows', 100], ['card'], UP_A_BIT, ['card'], ['leaves']],
    [['opensRow', 240], ['card'], ['foldsRowAndCard'], ['up', 1, 46]],
    [['card'], UP_A_BIT, ['card'], ['upAsAboveGrows', 10, 100, 1, 0]],
    [['up', 1, 250], ['card'], ['near', 10]],
    [['card'], ['opensRow', 240], ['foldsRow'], ['tap'], ['card']],
    [['card'], UP_A_BIT, ['card'], ['growsToEndAndOn']],
    [['leaves'], ['card'], UP_A_BIT, ['card'], ['upABit', 0, 255], ['upABit', 0, 255]],
    [['up', 1, 250], ['card'], ['reverts', 2], ['down', 2], ['works'], ['growsBelow', 1, 300]],
    [['card'], ['upABit', 1, 4], ['lastEndsAsRowShrinks']],
    [['card'], UP_A_BIT, ['card'], ['leavesAndReturns', 0], ['card'], UP_A_BIT, ['card'], ['leavesAndReturns', 1, 100]],
    [['jobs', 0], ['nudges', 2, 2, 2], ['asks'], ['nudges', 0, 0, 0], ['nudges', 0, 0, 0]],
    [['keyboard', 0], ['card'], ['upABit', 1, 22], ['keyboard', 0], ['lastEndsAsRowShrinks']],
  ];
  // Most of what can go wrong needs someone less than the card's height above the end.
  const choose = (random, at) => {
    if (random(5) < 2) return WEIGHTED[random(WEIGHTED.length)];
    if (!at.released) return at.card ? ['upABit', 'upABit', 'upABit', 'keyboard', 'tap', 'dock', 'nudges', 'opensRow'][random(8)] : ['card', 'card', 'keyboard', 'dock'][random(4)];
    if (at.gap > 0) return IN_A_GAP[random(IN_A_GAP.length)];
    if (at.card && at.below <= 1) return 'card';
    if (at.below > 450) return 'near';
    if (current().rows.some((row) => row.opened) && random(3) === 0) return at.card ? ['foldsRowAndCard', 'foldsRow'][random(2)] : 'card';
    return at.card ? SHRINKS[random(SHRINKS.length)] : ['card', 'asks', 'asksWithRow', 'permission', 'upABit'][random(5)];
  };

  const probe = () => {
    const view = shownScroller().getBoundingClientRect();
    for (const row of current().rows) {
      const node = current().list.nodeForKey(row.key);
      const box = node?.getBoundingClientRect();
      if (box && box.height > 0 && box.bottom > view.top + 2) return { node, place: () => node.getBoundingClientRect().top - document.querySelector('main').getBoundingClientRect().top };
    }
    return null;
  };

  const settle = async () => {
    let seen = '';
    let same = 0;
    for (let index = 0; index < 90 && same < 13; index += 1) {
      await painted();
      const { top, below, gap, spacer, released, button, card } = look();
      const next = [top, below, gap, spacer, released, button, card].join();
      same = next === seen ? same + 1 : 0;
      seen = next;
    }
  };

  const judge = (name, action, before, after, path, asked, done, { previous, clampedByContent, viewChanged, unseenEnd, endWasUnseen }) => {
    const wrong = [];
    const near = (a, b, by = 1) => Math.abs(a - b) <= by;
    const roomLost = Math.max(0, before.spacer - after.spacer);
    if (after.gap > after.needs + SLACK + 1) wrong.push('more empty space than his position needs');
    // The card gives back more than the spacer loses, and that can make up for a row folded with the same click.
    const folded = name === 'foldsRowAndCard' ? done : 0;
    if (after.gap > before.gap + folded + (action.card || ['coast', 'keyboard', 'composer'].includes(name) ? Math.max(roomLost, path.roomLost) : 0) + SLACK + 1) wrong.push('empty space grew by more than the card gave back');
    if (after.gap > 1 && !after.released) wrong.push('someone who follows has empty space');
    for (const id of SESSIONS) if (id !== useScene.getState().sessionId && gapIn(document.querySelector('[data-session="' + id + '"]')) > 1) wrong.push('a chat that was left keeps empty space');
    // Less than 40px up and back doesn't bring the follow back, with or without a card.
    const followsAgain = name !== 'endKey' || before.gap > 0 || before.button;
    if (action.kind === 'end' && !(after.below <= 1 && after.gap === 0 && !(after.released && followsAgain))) wrong.push('the real end was not reached');
    if (action.kind === 'enters' && after.gap > 0) wrong.push('a chat was entered with empty space');
    // A spacer that is back at its height before the next frame resizes nothing, so nothing pins someone who follows.
    const leftUnpinned = name === 'cardTwice' || name === 'leaves' || (!before.released && before.below > 41);
    if (!after.released && !useScene.getState().working && !leftUnpinned && after.below > 41) wrong.push('someone who follows is not at the end');
    if (after.released && !after.button && !after.card && !viewChanged && after.below > 41) wrong.push('no return button far from the end');
    if (name === 'keyboard' && before.released && after.released && after.gap === 0 && after.below <= 1 && before.below > 41 && path.most > 1) wrong.push('the keyboard brought him to the end and he does not follow');
    if (path.errors.length > 0) wrong.push(path.errors.length + ' errors: ' + path.errors[0]);
    if (!unseenEnd && before.button && after.below <= 1 && after.gap === 0 && after.released) wrong.push('he is at the real end and does not follow');
    if (!unseenEnd && after.below <= 1 && after.gap === 0 && after.button) wrong.push('a return button at the real end');
    if (name === 'nudges' && before.card && !before.button && before.question && path.climbed <= 30 && (before.released || before.below <= 1) && !after.card) wrong.push('a few pixels up closed the question');
    // Without a reply nothing takes the place of the empty space, and he stands at the real end.
    if (action.kind === 'back' && done > 0 && before.released && (before.gap > 0 || before.button) && !near(path.last, path.start)) wrong.push('he came back and his text stands ' + (path.last - path.start).toFixed(1) + 'px elsewhere');
    if (after.gap > 1 && after.needs > 41 && !after.button) wrong.push('more than 40px of empty space and no return button');
    if (path.withoutButton > 1) wrong.push('the return button came ' + path.withoutButton + ' frames after the empty space');
    if (path.buttonChanges > 1 && !['end', 'enters', 'back'].includes(action.kind) && (action.card || before.gap > 1 || after.gap > 1)) wrong.push('the return button changed ' + path.buttonChanges + ' times');
    if (!before.released || path.start === null || action.kind === 'end' || ['enters', 'back', 'free'].includes(action.kind)) return wrong;
    const standsAtRealEnd = before.below <= 1 && before.gap === 0;
    if (standsAtRealEnd && previous === 'tap' && action.card && !name.startsWith('closesAs') && after.gap > 0) wrong.push('someone at the very end was given empty space');
    // At the very end the text comes down as the card closes, for someone who reads there too, and stays there if it opens again.
    if (standsAtRealEnd && action.card && (after.spacer < before.spacer || path.roomLost > 1)) return wrong;
    // Content that leaves clamps someone at the real end, and the list corrects that later, without a card too.
    if (clampedByContent && (after.spacer === before.spacer || ['closesAsBelowGrows', 'closesAsRowArrives', 'asksWithRow', 'coast'].includes(name))) return wrong;
    // Content alone can bring someone within 40px of the end, or make the list see him leave and come back there.
    const contentAlone = after.spacer === before.spacer || name === 'closesAsAboveGrows';
    if (contentAlone && Math.min(before.below, after.below) <= 41 && before.gap === 0 && !after.released) return wrong;
    // Once the whole chat is in view he is at its end, and follows what comes next.
    if (path.sawItAll && !after.released) return wrong;
    if (path.clipped || ((standsAtRealEnd || endWasUnseen) && !after.released)) return wrong;
    if (action.kind === 'still') {
      // Less than the row's 8px above the end, the shorter row alone moves him, as it does without a card.
      const byRow = name === 'lastEndsAsRowShrinks' ? Math.max(0, 8 - before.below) : 0;
      if (path.most > byRow + 0.75) wrong.push('the text moved by ' + path.most.toFixed(1) + 'px');
      if (!after.released && !(after.below <= 1 && after.gap === 0)) wrong.push('he follows without having done anything');
    }
    if (action.kind === 'moves' && !near(path.last - path.start, done)) wrong.push('he scrolled ' + done + 'px and the text moved ' + (path.last - path.start).toFixed(1) + 'px');
    if (action.kind === 'moves' && path.off > 1.25) wrong.push('the text left his finger by ' + path.off.toFixed(1) + 'px');
    // Someone who reaches the end follows the card that opens or gives its room back there.
    const cardChangesAtEnd = !after.released && Math.abs(after.spacer - before.spacer) > 1;
    if (action.kind === 'down' && !cardChangesAtEnd) {
      const moved = path.start - path.last;
      if (moved < -1 || moved > before.below + 1) wrong.push('scrolling down by ' + done + 'px moved the text by ' + (-moved).toFixed(1) + 'px');
      if (before.button && before.below > 41 && before.gap === 0 && after.released && after.below < 39 && !viewChanged && !useScene.getState().working) wrong.push('he is less than 40px from the end and does not follow');
      if (done > before.below + 1 && before.gap === 0 && before.below > 41 && !viewChanged && !useScene.getState().working && !(after.below <= 1 && !after.released)) wrong.push('he reached the end and does not follow');
    }
    // Content that comes in with a question the card's room already covers pushes him from the end, as it does without one.
    if (asked && !after.card && !before.button && before.below <= 41 && after.spacer !== before.spacer) wrong.push('the question closed by itself');
    return wrong;
  };

  const reset = () => {
    scene({ jobs: 5, question: 0, permission: 0, inChat: false, working: false, touch: false, strip: false, tall: true, wide: false, scale: 1 });
  };

  window.play = async (seed, steps) => {
    let state = seed * 2654435761 >>> 0;
    const random = (below) => {
      state = state + 0x6d2b79f5 | 0;
      let t = Math.imul(state ^ state >>> 15, 1 | state);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) % below;
    };
    Math.random = () => random(1000) / 1000;
    reset();
    await settle();
    const log = [];
    const opening = OPENINGS[(seed - 1) % OPENINGS.length];
    let previous = null;
    let clampedByContent = false;
    let viewChanged = false;
    let unseenEnd = false;
    let gaps = 0;
    let climbed = 0;
    errors = [];
    for (let step = 0; step < steps; step += 1) {
      const before = look();
      const [name, ...draws] = opening[step] ?? [choose(random, before)];
      const draw = (below) => (draws.length > 0 ? draws.shift() % below : random(below));
      const action = ACTIONS[name];
      const marker = probe();
      const start = marker?.place() ?? null;
      let lacking = 0;
      let button = before.button;
      const path = { start, last: start, most: 0, off: 0, roomLost: 0, withoutButton: 0, buttonChanges: 0, clipped: before.top < 700 && action.kind !== 'still' };
      let scrolled = 0;
      let watching = true;
      let highest = before.spacer;
      const frames = [];
      const watch = (async () => {
        while (watching) {
          await painted();
          if (!watching) break;
          const spacer = spacerHeight();
          path.roomLost = Math.max(path.roomLost, highest - spacer);
          highest = Math.max(highest, spacer);
          const now = look();
          lacking = now.gap > 1 && now.needs > 41 && !now.button ? lacking + 1 : 0;
          path.withoutButton = Math.max(path.withoutButton, lacking);
          if (now.button !== button) path.buttonChanges += 1;
          button = now.button;
          if (!marker?.node.isConnected) continue;
          path.last = marker.place();
          path.sawItAll ||= now.end <= 0;
          const sight = 'text ' + (path.last - start).toFixed(1) + ' top ' + now.top.toFixed(1) + ' end ' + now.end + ' gap ' + now.gap.toFixed(1) + ' spacer ' + now.spacer.toFixed(1) + (now.released ? ' reads' : ' follows');
          if (sight !== frames.at(-1)) frames.push(sight);
          path.most = Math.max(path.most, Math.abs(path.last - start));
          if (name === 'coast') path.off = Math.max(path.off, Math.abs(path.last - start - scrolled));
        }
      })();
      // The list doesn't report leaving the end when only the view changes, with or without a card.
      if (name === 'keyboard' || name === 'turns' || name === 'strip') viewChanged = true;
      const asked = useScene.getState().question;
      const done = await action.run(draw, (px) => { scrolled += px; });
      await settle();
      watching = false;
      await watch;
      if (marker?.node.isConnected) path.last = marker.place();
      const after = look();
      const { question, inChat, permission } = useScene.getState();
      const opens = question > asked && !inChat && !permission;
      const line = step + ' ' + name + (done === undefined ? '' : ' ' + done) + ' | up ' + Math.round(before.below) + '>' + Math.round(after.below) + ' gap ' + Math.round(before.gap) + '>' + Math.round(after.gap) + ' spacer ' + Math.round(before.spacer) + '>' + Math.round(after.spacer) + ' ' + (before.released ? 'reads' : 'follows') + '>' + (after.released ? 'reads' : 'follows') + (after.button ? ' button' : '') + (after.card ? ' card' : '');
      log.push(line);
      path.errors = errors;
      errors = [];
      climbed = action.card || !before.released ? 0 : climbed + (action.kind === 'moves' ? done : 0);
      path.climbed = climbed;
      const endWasUnseen = unseenEnd;
      // Nor does it report an end that a taller view comes near without a scroll, or that a dock leaves and returns him to at once, until something else changes.
      unseenEnd = after.below <= 41 && after.gap === 0 && after.button && (unseenEnd || (['keyboard', 'turns', 'strip', 'dock'].includes(name) && after.top === before.top));
      const wrong = judge(name, action, before, after, path, opens, done, { previous, clampedByContent, viewChanged, unseenEnd, endWasUnseen });
      previous = name === 'tap' && before.released ? 'tap of a reader' : name;
      if (after.button) viewChanged = false;
      if (!after.released || after.gap > 0) clampedByContent = false;
      else if ((action.kind === 'free' || name === 'lastEndsAsRowShrinks') && after.below <= 1) clampedByContent = true;
      if (after.gap > 1) gaps += 1;
      if (wrong.length > 0) return { step, wrong, gaps, log: [JSON.stringify(useScene.getState()) + ' ' + [...document.querySelectorAll('[data-activity-part]')].map((part) => part.dataset.activityPart + part.getAttribute('aria-expanded')).join(' '), ...log.slice(-24), ...frames.slice(0, 25).map((sight) => '    ' + sight)] };
    }
    return { step: steps, wrong: [], gaps, log: [] };
  };

  const root = createRoot(document.getElementById('root'));
  flushSync(() => root.render(<I18nContext.Provider value={i18n}><ActivityRowContext.Provider value={activityRow}><App /></ActivityRowContext.Provider></I18nContext.Provider>));
  publishComposerInsets(document.querySelector('main'), { inset: SLOT, tailInset: TAIL });
  window.ready = true;
`;

async function createRandomFixture() {
  const fixture = createFixtureDir('activity-card-room-random');
  writeFileSync(path.join(fixture, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>');
  const stub = path.join(fixture, 'stub.tsx');
  writeFileSync(stub, `
    import { create } from 'zustand';
    export const useScene = create(() => ({ sessionId: 'ses_b', jobs: 5, question: 0, permission: 0, inChat: false, working: false, touch: false, strip: false, tall: true, wide: false, scale: 1 }));
    export const useShownSession = () => {
      const sessionId = useScene((scene) => scene.sessionId);
      return { session: { sessionId, directory: '/repo' }, early: false };
    };
  `);
  writeFileSync(path.join(fixture, 'fixture.tsx'), PAGE);
  return { fixture, ...await serveFixture({ root: fixture, aliases: [{ find: /^(?:\.\.?\/)+column\/useShownSession$/, replacement: stub }] }) };
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}
test('a reader keeps his place through random sequences around the activity card', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 120_000 + SEQUENCES * STEPS * 1_500,
}, async (context) => {
  const fixture = await createRandomFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    const evaluate = async (expression) => {
      const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, 120_000 + STEPS * 1_500);
      assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
      return result.result.value;
    };
    await client.send('Page.enable');
    const failures = [];
    let steps = 0;
    let gaps = 0;
    for (let seed = FIRST_SEED; seed < FIRST_SEED + SEQUENCES; seed += 1) {
      const scale = [1, 2, 3][seed % 3];
      await client.send('Emulation.setDeviceMetricsOverride', { width: 700, height: 820, deviceScaleFactor: scale, mobile: false });
      await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: seed % 2 ? 'reduce' : 'no-preference' }] });
      await client.send('Page.navigate', { url: `${fixture.url}?${seed}` });
      const deadline = Date.now() + 60_000;
      while (!await evaluate('window.ready === true')) {
        assert.ok(Date.now() < deadline, 'the fixture loads');
        await wait(50);
      }
      const played = await evaluate(`window.play(${seed}, ${STEPS})`);
      steps += played.step;
      gaps += played.gaps;
      if (played.wrong.length > 0) failures.push(`seed ${seed}, step ${played.step}: ${played.wrong.join('; ')}\n  ${played.log.join('\n  ')}`);
    }
    context.diagnostic(`seeds ${FIRST_SEED} to ${FIRST_SEED + SEQUENCES - 1}, ${steps} steps, ${gaps} with empty space, ${failures.length} sequences failed`);
    assert.equal(failures.length, 0, `replay one with OPENCHAMBER_CARD_ROOM_SEED=<seed> OPENCHAMBER_CARD_ROOM_SEQUENCES=1\n${failures.join('\n')}`);
    assert.ok(gaps >= steps / 20, `the sequences hardly reach the case they are for: ${gaps} of ${steps} steps`);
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
