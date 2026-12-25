import { afterAll, expect, test } from 'bun:test';
import { act, useRef } from 'react';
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
