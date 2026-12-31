// Run with: bun packages/ui/tests/chat-history-scroll.browser.mjs
// Uses production React and the transcript list (components/chat/engine) in a real Chromium page.
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
    CdpClient, createPageTarget, evaluateValue, launchChrome, reservePort, resolveChrome, wait,
} from '../../../scripts/perf/cdp.mjs';
import { createFixtureDir, serveFixture } from '../../../scripts/perf/fixture-page.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
// Prepend compensation loses sub-pixel remainders when row estimates are
// fractional, and whether they are depends on the measured average. One
// height profile can pass by luck, so the scenarios run over several.
const heightProfiles = [[5, 137], [7, 137], [3, 101], [6, 53], [4, 211]];
// Both layouts run the production per-row estimator. Touch corrections wait
// until the reader stops scrolling.
const modes = [
    { touch: false },
    { touch: true },
];

// Exercise the actual list component and its prop wiring without mounting the
// application or connecting to a user's backend. Only row content and the
// surrounding chat callbacks are supplied by the fixture.
const fixture = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { useTranscriptList } from '@/hooks/useTranscriptList';
import { useMessageListHandle } from '@/components/chat/timeline/useMessageListHandle';
import { holdPosition } from '@/components/chat/lib/scroll/positionHold';
import { IslandHost } from '@/components/chat/engine/native/IslandHost';
import { IslandHub } from '@/components/chat/engine/native/islandHub';
import { useNativeContext } from '@/components/chat/engine/native/useNativeContext';
import { createLiveTailStore } from '@/components/chat/timeline/liveTailStore';
import { I18nProvider } from '@/lib/i18n';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { ChildStoreManager } from '@/sync/child-store';
import { RuntimeAPIProvider } from '@/contexts/RuntimeAPIProvider';
import { createWebAPIs } from ${JSON.stringify(join(repo, 'packages/web/src/api/index.ts'))};
const childStores = new ChildStoreManager();
const apis = createWebAPIs();
const syncRuntime = { childStores, currentDirectory: { get: () => '/history-fixture', subscribe: () => () => {} } };
const frames = async count => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
};
const params = new URLSearchParams(location.search);
const heightPeriod = Number(params.get('period'));
const heightStep = Number(params.get('step'));
document.documentElement.classList.toggle('mobile-pointer', params.get('touch') === 'true');
// CSS supplies deterministic content heights and delayed image-like growth;
// the real row renderer, estimator, selection hold and list run unchanged.
const sizing = document.createElement('style');
document.head.append(sizing);
// The row rules from index.css, which the fixture does not load.
const rowRules = document.createElement('style');
rowRules.textContent = '.oc-transcript-row { contain: layout style paint; } .oc-transcript-content { position: relative; }';
document.head.append(rowRules);
const heights = new Map();
const paintHeights = () => {
    sizing.textContent = [...heights].map(([key, height]) =>
        '[data-turn-row="' + key + '"] { height:' + height + 'px; overflow:hidden }'
    ).join('\\n');
};
const rowsFrom = (from, count, older = false) => Array.from({ length: count }, (_, i) => {
    const key = 'row-' + (from + i);
    const height = 180 + ((from + i + 100) % heightPeriod) * heightStep;
    heights.set(key, older ? 90 : height);
    if (older) setTimeout(() => { heights.set(key, height); paintHeights(); }, 180);
    const message = {
        info: { id: key, sessionID: 'history-fixture', role: 'assistant', agent: 'build',
            providerID: 'fixture', modelID: 'fixture', time: { created: 1, completed: 2 },
            tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0 },
        parts: [{ id: 'text-' + key, type: 'text',
            text: Array(Math.ceil((height + 40) / 26)).fill('Row ' + key).join('\\n'),
            sessionID: 'history-fixture', messageID: key }],
    };
    paintHeights();
    return {
        key, kind: 'turn-message', depth: 0, messageId: key, slice: null, final: false,
        underFold: false, gapBelow: false,
        entry: { key, kind: 'turn', isLastTurn: false, turn: {
            turnId: key, userMessage: { info: { id: 'prompt-' + key, role: 'user', time: { created: 1 } }, parts: [] },
            assistantMessages: [message],
        } },
    };
});
const noop = () => {};
// A reader opens and closes a row with a press on it, which the list hears.
const press = (scroller, key) => scroller.querySelector('[data-turn-row="' + key + '"]')
    .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
let list;
// The chat opens a session at its end (useChatTimelineScroll's entry pin).
const registerList = value => {
    if (value && !list) value.scrollToEnd({ animated: false });
    list = value;
};
const rowContext = {
    sessionIsWorking: false, turnExpansion: new Map(), onToggleTurnActivity: noop,
    shouldAnimateUserMessage: () => false, onUserAnimationConsumed: noop,
    streamingTailKey: null, liveTail: createLiveTailStore(), activeStreamingMessageId: null, activeStreamingPhase: null,
};
const hub = new IslandHub();
const listRef = { current: null };
const handleRef = { current: null };
const motionRef = { current: null };
function Transcript({ rows, footerHeight }) {
    const nativeContext = useNativeContext(hub, 'history-fixture', undefined);
    const transcript = useTranscriptList({
        sessionKey: 'history-fixture', rows, stickyRowIndices: undefined, endPinningReleased: true,
        showReasoningTraces: false, collapsibleThinkingBlocks: false, registerList,
        listRef, motionRef, hub, rowContext, nativeContext,
    });
    const indexes = React.useMemo(() => {
        const byKey = new Map(rows.map((row, index) => [row.key, index]));
        return { messageIndexMap: byKey, turnIndexMap: byKey, rowIndexByKey: byKey, foldKeysByMessageId: new Map(), directRowMessageIds: new Set(), turnByAssistantMessageId: new Map() };
    }, [rows]);
    useMessageListHandle(handleRef, {
        sessionKey: 'history-fixture', listRef, rows, indexes, expandTurnActivity: () => false, unreadReply: null,
    });
    // The chat's fixed 48 px "Load older" slot (ChatContainer.tsx). With
    // nothing above the rows, a reader at scrollTop 0 is at the list's
    // start, and the list shows a prepend from the top in any version.
    return <>
        <div ref={transcript.setScroller} style={{ height: 600, width: 800, overflow: 'auto', overflowAnchor: 'none' }}>
            <div className="oc-transcript-content">
                <div ref={transcript.setHeader}><div style={{ height: 48 }} /></div>
                <div ref={transcript.setList} />
                <div ref={transcript.setFooter}><div style={{ height: footerHeight }} /></div>
            </div>
        </div>
        <IslandHost hub={hub} />
    </>;
}
function App() {
    const [rows, setRows] = React.useState(() => rowsFrom(20, 60));
    const [footerHeight, setFooterHeight] = React.useState(50);
    window.runScenario = async (moveWhileLoading) => {
        await frames(40);
        document.documentElement.classList.toggle('mobile-pointer', params.get('touch') === 'true');
        const scroller = list.getScrollableNode();
        const moveTo = top => {
            scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -500, bubbles: true }));
            scroller.scrollTop = top;
        };
        // A reader scrolls up in steps from the end.
        scroller.scrollTop = scroller.scrollHeight;
        await frames(10);
        moveTo(1200);
        await frames(10);
        moveTo(moveWhileLoading ? 600 : 0);
        await frames(40);
        // The request begins here. The reader can keep scrolling before the
        // page arrives; preservation must use their latest visible position.
        if (moveWhileLoading) {
            await new Promise(resolve => setTimeout(resolve, 80));
            moveTo(100);
            await frames(10);
        }
        const visible = [...scroller.querySelectorAll('[data-turn-row]')].find(
            node => node.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top + 1,
        );
        if (!visible) throw new Error('No visible anchor');
        const key = visible.dataset.turnRow;
        const read = () => {
            const node = scroller.querySelector('[data-turn-row="' + key + '"]');
            return node ? node.getBoundingClientRect().top - scroller.getBoundingClientRect().top : null;
        };
        const before = read();
        const samples = [];
        setRows(current => [...rowsFrom(0, 20, true), ...current]);
        const started = performance.now();
        // Sample what each frame paints: rows are in normal flow, so a read
        // in a task between frames forces a layout that already holds the
        // next growth (each older row grows on its own timer) before the
        // list's resize observer moved the viewport for it. An observer made
        // after the list's runs after it in the same frame, before paint.
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;top:0;left:0;height:1px;width:1px';
        document.body.append(probe);
        let sampling = true;
        const sampler = new ResizeObserver(() => { if (sampling) samples.push(read()); });
        sampler.observe(probe);
        for (let i = 0; i < 70; i++) {
            probe.style.width = (i % 2 ? 1 : 2) + 'px';
            await frames(1);
        }
        sampling = false;
        sampler.disconnect();
        probe.remove();
        const elapsed = performance.now() - started;
        const after = read();
        setFooterHeight(500);
        setRows(current => [...current, ...rowsFrom(80, 1)]);
        await frames(20);
        const tailGrowthShift = read() - after;
        return {
            key, before, after, elapsed, frameCount: samples.length,
            dataCount: list.getState().data.length,
            missingFrames: samples.filter(value => value === null).length,
            maxShift: Math.max(...samples.filter(value => value !== null).map(value => Math.abs(value - before))),
            tailGrowthShift,
        };
    };
    // A steady scroll toward older rows, far from the start, through rows
    // whose estimate exceeds its painted content. The list builds rows three
    // viewports ahead, so the scroll runs past that window: each row built
    // above the reader is a size correction. Every frame checks whether the
    // list moved scrollTop on its own; on touch that has to wait until the
    // scroll stops.
    window.runScrollScenario = async () => {
        await frames(40);
        document.documentElement.classList.toggle('mobile-pointer', params.get('touch') === 'true');
        const scroller = list.getScrollableNode();
        scroller.scrollTop = scroller.scrollHeight;
        await frames(10);
        const set = top => {
            scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -30, bubbles: true }));
            scroller.scrollTop = top;
        };
        set(scroller.scrollTop - 1200);
        await frames(10);
        set(scroller.scrollTop - 1200);
        await frames(10);
        let expected = scroller.scrollTop;
        const startTop = expected;
        const corrections = [];
        for (let i = 0; i < 150; i++) {
            if (i % 15 === 7) {
                // Rows above the reader take a new size mid-scroll, as an
                // image or a late highlight does: each is a correction.
                const rows = [...scroller.querySelectorAll('[data-turn-row]')];
                const first = rows.findIndex(node => node.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top);
                for (const node of rows.slice(Math.max(0, first - 4), Math.max(0, first - 1))) {
                    heights.set(node.dataset.turnRow, (heights.get(node.dataset.turnRow) ?? 180) + 40);
                }
                paintHeights();
            }
            expected -= 40;
            set(expected);
            await frames(1);
            await new Promise(resolve => setTimeout(resolve, 0));
            const deviation = scroller.scrollTop - expected;
            if (Math.abs(deviation) > 1) corrections.push(Math.round(deviation));
            expected = scroller.scrollTop;
        }
        const visible = [...scroller.querySelectorAll('[data-turn-row]')].find(
            node => node.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top + 1,
        );
        const key = visible.dataset.turnRow;
        const read = () => {
            const node = scroller.querySelector('[data-turn-row="' + key + '"]');
            return node ? node.getBoundingClientRect().top - scroller.getBoundingClientRect().top : null;
        };
        const atStop = read();
        const topAtStop = scroller.scrollTop;
        await new Promise(resolve => setTimeout(resolve, 600));
        await frames(5);
        return {
            startTop: Math.round(startTop), endTop: Math.round(topAtStop),
            corrections: corrections.length, correctedPx: corrections.reduce((sum, value) => sum + value, 0),
            correctedAtRestPx: Math.round(scroller.scrollTop - topAtStop),
            restShift: read() === null ? null : read() - atStop,
        };
    };
    // On touch, near the end: rows above the reader grow while the finger
    // scrolls, so the correction waits as a transform on the content. The
    // list's reported geometry has to be where the reader is, not where
    // scrollTop is.
    // A reader scrolls up most of a viewport, then opens and closes an item
    // near the top of the screen. The item's header must stay where it was
    // clicked: an open grows below it, a close shrinks below it, whichever
    // row the list was keeping in place before the scroll.
    window.runToggleScenario = () => toggleScenario().catch(error => ({ error: String(error) }));
    const toggleScenario = async () => {
        await frames(40);
        const scroller = list.getScrollableNode();
        const userScroll = top => {
            scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -150, bubbles: true }));
            scroller.scrollTop = top;
        };
        scroller.scrollTop = scroller.scrollHeight;
        await frames(10);
        userScroll(Math.round(scroller.scrollHeight / 2));
        await frames(10);
        for (let i = 0; i < 3; i++) {
            userScroll(scroller.scrollTop - 150);
            await frames(3);
        }
        const viewTop = () => scroller.getBoundingClientRect().top;
        // The first row whose header is on screen, below the row the list
        // was keeping before the scroll moved it down the screen.
        const toggled = [...scroller.querySelectorAll('[data-turn-row]')].find(node => {
            const top = node.getBoundingClientRect().top - viewTop();
            return top >= 10 && top <= 400;
        });
        if (!toggled) throw new Error('No row near the top of the screen');
        const key = toggled.dataset.turnRow;
        const read = () => scroller.querySelector('[data-turn-row="' + key + '"]').getBoundingClientRect().top - viewTop();
        const height = heights.get(key);
        const before = read();
        press(scroller, key);
        heights.set(key, height + 400);
        paintHeights();
        await frames(10);
        const openShift = read() - before;
        press(scroller, key);
        heights.set(key, height);
        paintHeights();
        await frames(10);
        const closeShift = read() - before;
        // A row just above the screen grows in the same frame as a scroll up
        // that brings it on screen, and the resize observer reports it before
        // the scroll event: the list corrects for the growth once, and the
        // reader's row moves by the scroll alone. Undoing the scroll as if it
        // were the growth's shift made a wheel scroll skip while rows built.
        const rows = [...scroller.querySelectorAll('[data-turn-row]')];
        const topIndex = rows.findIndex(node => node.getBoundingClientRect().bottom > viewTop() + 1);
        const reference = rows[topIndex].dataset.turnRow;
        const grown = rows[topIndex - 1].dataset.turnRow;
        const referenceTop = () => scroller.querySelector('[data-turn-row="' + reference + '"]').getBoundingClientRect().top - viewTop();
        const scrollTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
        let writes = 0;
        Object.defineProperty(scroller, 'scrollTop', { configurable: true, get() { return scrollTop.get.call(this); }, set(value) { writes += 1; scrollTop.set.call(this, value); } });
        const referenceBefore = referenceTop();
        heights.set(grown, heights.get(grown) + 100);
        paintHeights();
        userScroll(scroller.scrollTop - 150);
        await frames(10);
        delete scroller.scrollTop;
        return {
            key, before: Math.round(before), openShift: Math.round(openShift), closeShift: Math.round(closeShift),
            pendingShift: Math.round(referenceTop() - referenceBefore), pendingWrites: writes - 1,
        };
    };
    // A long fold: a header opens rows taller than three viewports below it;
    // the reader scrolls into them and back up to the header, then closes it.
    // The header has to stay where it was clicked, whichever row the list
    // was keeping in place, even one the close removes.
    window.runFoldScenario = () => foldScenario().catch(error => ({ error: String(error) }));
    const foldScenario = async () => {
        await frames(40);
        const scroller = list.getScrollableNode();
        const userScroll = top => {
            scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -150, bubbles: true }));
            scroller.scrollTop = top;
        };
        const viewTop = () => scroller.getBoundingClientRect().top;
        const topOf = key => scroller.querySelector('[data-turn-row="' + key + '"]')?.getBoundingClientRect().top - viewTop();
        scroller.scrollTop = scroller.scrollHeight;
        await frames(10);
        userScroll(Math.round(scroller.scrollHeight / 2));
        await frames(10);
        const header = [...scroller.querySelectorAll('[data-turn-row]')].find(node => {
            const top = node.getBoundingClientRect().top - viewTop();
            return top >= 50 && top <= 300;
        });
        if (!header) throw new Error('No header near the top of the screen');
        const key = header.dataset.turnRow;
        const at = Number(key.slice('row-'.length));
        press(scroller, key);
        setRows(current => {
            const index = current.findIndex(row => row.key === key);
            return [...current.slice(0, index + 1), ...rowsFrom(1000 + at * 100, 20), ...current.slice(index + 1)];
        });
        await frames(20);
        const opened = topOf(key);
        // Far enough that the row the list keeps is one of the opened rows,
        // and back up less than a screen, so the list still keeps that row.
        userScroll(scroller.scrollTop + 500);
        await frames(10);
        for (let i = 0; i < 3; i++) {
            userScroll(scroller.scrollTop - 150);
            await frames(3);
        }
        const before = topOf(key);
        press(scroller, key);
        setRows(current => current.filter(row => {
            const n = Number(row.key.slice('row-'.length));
            return n < 1000 + at * 100 || n >= 1000 + at * 100 + 20;
        }));
        await frames(20);
        return { key, opened: Math.round(opened), before: Math.round(before), closeShift: Math.round(topOf(key) - before) };
    };
    // Near the end, rows above the reader shrink by more than the distance
    // to the end, so the browser clamps scrollTop before the list sees it.
    // That clamp is not the reader's scroll: their row stays put.
    window.runShrinkScenario = () => shrinkScenario().catch(error => ({ error: String(error) }));
    const shrinkScenario = async () => {
        await frames(40);
        const scroller = list.getScrollableNode();
        scroller.scrollTop = scroller.scrollHeight;
        await frames(10);
        scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
        scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - 100;
        await frames(10);
        const viewTop = () => scroller.getBoundingClientRect().top;
        const rows = [...scroller.querySelectorAll('[data-turn-row]')];
        const topIndex = rows.findIndex(node => node.getBoundingClientRect().bottom > viewTop() + 1);
        const reference = rows[topIndex + 1].dataset.turnRow;
        const referenceTop = () => scroller.querySelector('[data-turn-row="' + reference + '"]').getBoundingClientRect().top - viewTop();
        const before = referenceTop();
        for (const node of rows.slice(Math.max(0, topIndex - 3), topIndex)) {
            heights.set(node.dataset.turnRow, heights.get(node.dataset.turnRow) - 100);
        }
        paintHeights();
        await frames(10);
        return { before: Math.round(before), shift: Math.round(referenceTop() - before) };
    };
    // A session opens at a held row (an unread reply, a remembered place, a
    // message link) and rows above it take their real height meanwhile. The
    // hold and the list both correct for that growth: one of them has to.
    window.runHoldScenario = (navigation) => holdScenario(navigation).catch(error => ({ error: String(error) }));
    const holdScenario = async (navigation) => {
        await frames(40);
        const scroller = list.getScrollableNode();
        const anchor = { messageId: 'row-60', rowKey: 'row-60', offsetTop: 60 };
        const align = () => handleRef.current.alignViewportAnchor(anchor);
        const viewTop = () => scroller.getBoundingClientRect().top;
        const read = () => scroller.querySelector('[data-turn-row="row-60"]').getBoundingClientRect().top - viewTop();
        const first = align();
        let hold = null;
        if (navigation) handleRef.current.holdViewportAnchor(anchor);
        else hold = holdPosition({
            node: scroller, messageId: anchor.messageId, first, align, isCurrent: () => true, waitForRow: false,
            onSettled: noop, onInput: noop, onLost: noop, onFinish: noop,
        });
        await frames(12);
        const samples = [];
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;top:0;left:0;height:1px;width:1px';
        document.body.append(probe);
        const sampler = new ResizeObserver(() => samples.push(Math.round(read() * 10) / 10));
        sampler.observe(probe);
        const grow = async (key, by) => {
            heights.set(key, heights.get(key) + by);
            paintHeights();
            for (let i = 0; i < 6; i++) {
                probe.style.width = (i % 2 ? 1 : 2) + 'px';
                await frames(1);
            }
        };
        await grow('row-57', 171);
        await grow('row-59', 90);
        await grow('row-58', -120);
        // Older history arrives above the held row and takes its height later.
        // The hold's frame comes first, before the list has moved the viewport.
        await frames(1);
        flushSync(() => setRows(current => [...rowsFrom(0, 20, true), ...current]));
        align();
        for (let i = 0; i < 40; i++) {
            probe.style.width = (i % 2 ? 1 : 2) + 'px';
            await frames(1);
        }
        sampler.disconnect();
        probe.remove();
        hold?.cancel();
        return { samples, maxShift: Math.max(...samples.map(value => Math.abs(value - anchor.offsetTop))) };
    };
    window.runEndScenario = async () => {
        await frames(40);
        document.documentElement.classList.toggle('mobile-pointer', params.get('touch') === 'true');
        const scroller = list.getScrollableNode();
        scroller.scrollTop = scroller.scrollHeight;
        await frames(10);
        const content = scroller.firstElementChild;
        const visualBelow = () => content.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
        let worst = 0;
        let pending = 0;
        for (let i = 0; i < 6; i++) {
            const rows = [...scroller.querySelectorAll('[data-turn-row]')];
            const first = rows.findIndex(node => node.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top);
            for (const node of rows.slice(Math.max(0, first - 3), Math.max(0, first - 1))) {
                heights.set(node.dataset.turnRow, (heights.get(node.dataset.turnRow) ?? 180) + 30);
            }
            paintHeights();
            scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -10, bubbles: true }));
            scroller.scrollTop -= 5;
            await frames(2);
            const state = list.getState();
            const reported = state.contentLength - state.scroll - state.scrollLength;
            if (content.style.transform) pending += 1;
            worst = Math.max(worst, Math.abs(reported - visualBelow()));
        }
        return { pending, worst: Math.round(worst) };
    };
    return <Transcript rows={rows} footerHeight={footerHeight} />;
}
createRoot(document.getElementById('root')).render(
    <SyncRuntimeContext.Provider value={syncRuntime}>
        <RuntimeAPIProvider apis={apis}><I18nProvider><App /></I18nProvider></RuntimeAPIProvider>
    </SyncRuntimeContext.Provider>
);
`;

const fixtureDir = createFixtureDir('history-scroll', 'packages/ui/tmp');
let server;
let chrome;
let client;
try {
    writeFileSync(join(fixtureDir, 'fixture.tsx'), fixture);
    writeFileSync(join(fixtureDir, 'index.html'), '<!doctype html><div id="root"></div><script type="module" src="/fixture.tsx"></script>');
    const chromePath = resolveChrome();
    server = await serveFixture({ root: fixtureDir });
    const origin = server.url;
    const port = await reservePort();
    chrome = launchChrome({ chrome: chromePath, port, profileDir: join(fixtureDir, 'profile'), headless: true });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Runtime.enable');
    await client.send('Page.enable');
    const exceptions = [];
    client.on('Runtime.exceptionThrown', event => exceptions.push(event.exceptionDetails));
    for (const mode of modes) for (const [period, step] of heightProfiles) for (const moveWhileLoading of [false, true]) {
        const loaded = client.once('Page.loadEventFired');
        await client.send('Page.navigate', {
            url: `${origin}?moving=${moveWhileLoading}&period=${period}&step=${step}&touch=${mode.touch}`,
        });
        await loaded;
        let ready = false;
        for (let attempt = 0; attempt < 100; attempt++) {
            ready = await evaluateValue(client, 'typeof window.runScenario === "function"');
            if (ready) break;
            await wait(100);
        }
        assert.ok(ready, 'The browser fixture mounted');
        const result = await evaluateValue(client, `window.runScenario(${moveWhileLoading})`);
        console.log(JSON.stringify({ ...mode, period, step, moveWhileLoading, ...result }));
        assert.deepEqual(exceptions, [], 'No browser runtime errors');
        assert.equal(result.dataCount, 81, 'The prepend and tail append actually committed');
        assert.equal(result.frameCount, 70);
        assert.ok(result.elapsed < 5_000, 'The renderer was producing frames without background throttling');
        assert.equal(result.missingFrames, 0, 'The visible row stayed mounted');
        assert.ok(result.maxShift <= 1, `History shifted the visible anchor by ${result.maxShift}px`);
        assert.ok(Math.abs(result.tailGrowthShift) <= 1, 'Content below the reader must not move them');
    }
    // The touch layout's deferral: without it the list corrects scrollTop
    // during the scroll (the control that the scenario makes corrections);
    // with it, nothing moves until the scroll stops, and the reader's row
    // stays put through the one correction at rest.
    const scrolls = {};
    for (const touch of [false, true]) {
        const loaded = client.once('Page.loadEventFired');
        await client.send('Page.navigate', { url: `${origin}?period=5&step=137&touch=${touch}` });
        await loaded;
        for (let attempt = 0; attempt < 100 && !(await evaluateValue(client, 'typeof window.runScrollScenario === "function"')); attempt++) await wait(100);
        scrolls[touch] = await evaluateValue(client, 'window.runScrollScenario()');
        console.log(JSON.stringify({ scroll: true, touch, ...scrolls[touch] }));
        assert.deepEqual(exceptions, [], 'No browser runtime errors');
        assert.ok(scrolls[touch].startTop > 2400, 'The scroll stays more than two viewports from the start');
    }
    assert.ok(scrolls[false].corrections > 0, 'Rows measured above the reader correct the scroll position');
    assert.equal(scrolls[true].corrections, 0, 'On touch, corrections wait until the scroll stops');
    assert.ok(Math.abs(scrolls[true].correctedAtRestPx) > 1, 'The deferred correction lands at rest');
    assert.ok(scrolls[true].restShift !== null && Math.abs(scrolls[true].restShift) <= 1, `The correction at rest moved the reader's row by ${scrolls[true].restShift}px`);
    {
        const loaded = client.once('Page.loadEventFired');
        await client.send('Page.navigate', { url: `${origin}?period=1&step=0&touch=false` });
        await loaded;
        for (let attempt = 0; attempt < 100 && !(await evaluateValue(client, 'typeof window.runToggleScenario === "function"')); attempt++) await wait(100);
        const toggle = await evaluateValue(client, 'window.runToggleScenario()');
        console.log(JSON.stringify({ toggle: true, ...toggle }));
        assert.deepEqual(exceptions, [], 'No browser runtime errors');
        assert.equal(toggle.error, undefined, 'The toggle scenario ran');
        assert.ok(Math.abs(toggle.openShift) <= 1, `Opening an item moved its header by ${toggle.openShift}px`);
        assert.ok(Math.abs(toggle.closeShift) <= 1, `Closing an item moved its header by ${toggle.closeShift}px`);
        assert.ok(Math.abs(toggle.pendingShift - 150) <= 1, `A scroll of 150 px with a growth above the screen moved the reader's row by ${toggle.pendingShift}px`);
        assert.ok(toggle.pendingWrites <= 1, `The list corrected one growth ${toggle.pendingWrites} times`);
    }
    {
        const loaded = client.once('Page.loadEventFired');
        await client.send('Page.navigate', { url: `${origin}?period=1&step=0&touch=false` });
        await loaded;
        for (let attempt = 0; attempt < 100 && !(await evaluateValue(client, 'typeof window.runFoldScenario === "function"')); attempt++) await wait(100);
        const fold = await evaluateValue(client, 'window.runFoldScenario()');
        console.log(JSON.stringify({ fold: true, ...fold }));
        assert.deepEqual(exceptions, [], 'No browser runtime errors');
        assert.equal(fold.error, undefined, 'The fold scenario ran');
        assert.ok(fold.before > 0 && fold.before < 600, `The header is on screen before the close (${fold.before}px)`);
        assert.ok(Math.abs(fold.closeShift) <= 1, `Closing a long fold moved its header by ${fold.closeShift}px`);
    }
    {
        const loaded = client.once('Page.loadEventFired');
        await client.send('Page.navigate', { url: `${origin}?period=1&step=0&touch=false` });
        await loaded;
        for (let attempt = 0; attempt < 100 && !(await evaluateValue(client, 'typeof window.runShrinkScenario === "function"')); attempt++) await wait(100);
        const shrink = await evaluateValue(client, 'window.runShrinkScenario()');
        console.log(JSON.stringify({ shrink: true, ...shrink }));
        assert.deepEqual(exceptions, [], 'No browser runtime errors');
        assert.equal(shrink.error, undefined, 'The shrink scenario ran');
        assert.ok(Math.abs(shrink.shift) <= 1, `Rows shrinking above the reader near the end moved the reader's row by ${shrink.shift}px`);
    }
    for (const navigation of [false, true]) {
        const loaded = client.once('Page.loadEventFired');
        await client.send('Page.navigate', { url: `${origin}?period=1&step=0&touch=false` });
        await loaded;
        for (let attempt = 0; attempt < 100 && !(await evaluateValue(client, 'typeof window.runHoldScenario === "function"')); attempt++) await wait(100);
        const hold = await evaluateValue(client, `window.runHoldScenario(${navigation})`);
        console.log(JSON.stringify({ hold: true, navigation, ...hold }));
        assert.deepEqual(exceptions, [], 'No browser runtime errors');
        assert.equal(hold.error, undefined, 'The hold scenario ran');
        assert.ok(hold.samples.length >= 12, 'The hold scenario sampled painted frames');
        assert.ok(hold.maxShift <= 1, `Rows growing above a held row painted it ${hold.maxShift}px away`);
    }
    {
        const loaded = client.once('Page.loadEventFired');
        await client.send('Page.navigate', { url: `${origin}?period=5&step=137&touch=true` });
        await loaded;
        for (let attempt = 0; attempt < 100 && !(await evaluateValue(client, 'typeof window.runEndScenario === "function"')); attempt++) await wait(100);
        const end = await evaluateValue(client, 'window.runEndScenario()');
        console.log(JSON.stringify({ end: true, ...end }));
        assert.deepEqual(exceptions, [], 'No browser runtime errors');
        assert.ok(end.pending > 0, 'Near the end on touch, a correction waits while the finger scrolls');
        assert.ok(end.worst <= 1, `The reported distance to the end differs from what the reader sees by ${end.worst}px`);
    }
} finally {
    client?.socket.close();
    if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
        const exited = new Promise(resolve => chrome.once('exit', resolve));
        chrome.kill();
        await exited;
    }
    await server?.close();
    rmSync(fixtureDir, { recursive: true, force: true });
}
