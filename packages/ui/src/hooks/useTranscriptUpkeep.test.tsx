import { afterAll, expect, spyOn, test } from 'bun:test';
import { act, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';

const dom = installDom(() => new Promise<Response>(() => {}));
const resized: Array<() => void> = [];
const { ResizeObserver: original } = globalThis;
globalThis.ResizeObserver = class {
    constructor(run: ResizeObserverCallback) { resized.push(() => run([], this)); }
    observe() {}
    unobserve() {}
    disconnect() {}
};
const { markShownPlace } = await import('@/components/chat/lib/scroll/placeOnEntry');
const timing = await import('@/lib/timing/afterDelay');
const { useTranscriptUpkeep } = await import('./useTranscriptUpkeep');
afterAll(() => {
    globalThis.ResizeObserver = original;
    dom.restore();
});

test('a composer that grows before the column opens moves a chat shown at its end and leaves one shown at a message', async () => {
    const Box = () => {
        const boxRef = useRef<HTMLDivElement>(null);
        useTranscriptUpkeep({ boxRef, sessionId: 'chat', hidden: true, shown: true, previewed: true, caughtUp: true, refreshing: false });
        return <div ref={boxRef}><div data-transcript="" data-session-key="chat"><p data-message-id="reply" /><div data-tail-reserve="" /></div></div>;
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(<Box />));
    const node = host.querySelector<HTMLElement>('[data-transcript]');
    if (!node) throw new Error('no transcript');
    let height = 1000;
    Object.defineProperties(node, { scrollHeight: { get: () => height }, clientHeight: { get: () => 400 } });
    const grow = () => {
        height += 50;
        for (const run of resized) run();
        return node.scrollTop;
    };
    node.scrollTop = 200;
    markShownPlace(node);
    expect(grow()).toBe(200);
    node.scrollTop = height - 400;
    markShownPlace(node);
    expect(grow()).toBeGreaterThanOrEqual(height - 400);
    await act(async () => root.unmount());
});

test('a press keeps the place the upkeep gave a chat, and takes a chat it never drew to the end', async () => {
    let refresh = () => {};
    const delay = spyOn(timing, 'afterDelay').mockImplementation((_ms, run) => {
        refresh = run;
        return () => {};
    });
    let upkeep: ReturnType<typeof useTranscriptUpkeep> = null;
    const Box = ({ hidden, shown }: { hidden: boolean; shown: boolean }) => {
        const boxRef = useRef<HTMLDivElement>(null);
        const current = useTranscriptUpkeep({ boxRef, sessionId: 'left', hidden, shown, previewed: shown, caughtUp: false, refreshing: true });
        useEffect(() => { upkeep = current; });
        return <div ref={boxRef}><div data-transcript="" data-session-key="left"><p data-message-id="reply" /></div></div>;
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const render = (hidden: boolean, shown: boolean) => act(async () => root.render(<Box hidden={hidden} shown={shown} />));
    await render(false, true);
    const node = host.querySelector<HTMLElement>('[data-transcript]');
    if (!node) throw new Error('no transcript');
    Object.defineProperties(node, { scrollHeight: { value: 1000 }, clientHeight: { value: 400 } });
    const pressAfter = async (stands: 'end' | 'row' | null) => {
        await render(false, true);
        await render(true, false);
        if (stands) {
            await act(async () => refresh());
            if (!upkeep) throw new Error('no upkeep pass');
            upkeep.onApplied(upkeep.revision, stands === 'end');
        }
        node.scrollTop = 200;
        await render(true, true);
        return node.scrollTop;
    };
    expect(await pressAfter('row')).toBe(200);
    expect(await pressAfter('end')).toBeGreaterThanOrEqual(600);
    expect(await pressAfter(null)).toBeGreaterThanOrEqual(600);
    await act(async () => root.unmount());
    delay.mockRestore();
});
