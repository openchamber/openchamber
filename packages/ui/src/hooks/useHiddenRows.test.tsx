import { afterAll, expect, test } from 'bun:test';
import { Activity, act, memo } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { MessageListHandle } from '@/components/chat/timeline/types';
import type { Message, Part } from '@/lib/opencode/model';

const dom = installDom(() => new Promise<Response>(() => {}));
const idle = new Map<number, () => void>();
let requested = 0;
const { requestIdleCallback, cancelIdleCallback } = window;
window.requestIdleCallback = (run) => {
    requested += 1;
    idle.set(requested, () => run({ didTimeout: false, timeRemaining: () => 10 }));
    return requested;
};
window.cancelIdleCallback = (request) => { idle.delete(request); };
const { useHiddenRows } = await import('./useHiddenRows');
const { useTranscriptTail } = await import('./useTranscriptTail');
const { IslandHub } = await import('@/components/chat/engine/native/islandHub');
const { IslandHost } = await import('@/components/chat/engine/native/IslandHost');
const { createLiveTailStore } = await import('@/components/chat/timeline/liveTailStore');
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { catchUpTranscript } = await import('@/sync/transcript-tail');
afterAll(() => {
    Object.assign(window, { requestIdleCallback, cancelIdleCallback });
    dom.restore();
});

// SAFETY: the hook only passes the handle on.
const handle = {} as MessageListHandle;
const listRef = { current: { getState: () => { throw new Error('unused'); }, getScrollableNode: () => null, scrollToEnd: () => {}, scrollToOffset: () => {}, scrollToIndex: () => {} } };
const rest = () => {
    const due = [...idle.values()];
    idle.clear();
    for (const run of due) run();
};

test('a hidden transcript takes its latest rows in idle time, and a shown one does not', async () => {
    const applied: string[] = [];
    const hub = new IslandHub();
    const liveTail = createLiveTailStore();
    const Transcript = ({ rows, hidden }: { rows: string; hidden: boolean }) => {
        useHiddenRows({
            onHiddenRows: hidden ? () => {} : undefined,
            listRef,
            takeHiddenRows: () => { applied.push(rows); return true; },
            handle,
            liveTail,
            hub,
            onDrawn: () => {},
        });
        return null;
    };
    const root = createRoot(document.createElement('div'));
    const show = (rows: string, hidden: boolean) => act(async () => root.render(<Activity mode={hidden ? 'hidden' : 'visible'}><Transcript rows={rows} hidden={hidden} /></Activity>));
    await show('first', false);
    rest();
    expect(applied).toEqual([]);
    await show('second', true);
    await show('third', true);
    rest();
    expect(applied).toEqual(['third']);
    await act(async () => root.unmount());
});

test('a hidden chat counts as drawn only once the new blocks in its rows have their content', async () => {
    const reply: Message = { id: 'reply', sessionID: 'chat', role: 'assistant', agent: 'build', providerID: 'mock', modelID: 'mock', time: { created: 1 } };
    const text: Part = { id: 'text', sessionID: 'chat', messageID: 'reply', type: 'text', text: 'One', time: { start: 1 } };
    const sdk = OpenCode.make({ baseUrl: 'http://rows.test', fetch: () => new Promise<Response>(() => undefined) });
    const hub = new IslandHub();
    const liveTail = createLiveTailStore();
    const block = document.createElement('div');
    const reported: string[] = [];
    const onHiddenRows = () => { reported.push(block.textContent); };
    const message = { info: reply, parts: [text] };
    let added = false;
    const takeHiddenRows = () => {
        if (!added) hub.mount(block, <p>diff</p>);
        added = true;
        hub.commit();
        return true;
    };
    const Host = memo(() => <IslandHost hub={hub} />);
    const Transcript = ({ hidden }: { hidden: boolean }) => {
        const onDrawn = useTranscriptTail({
            enabled: true, sessionId: 'chat', directory: '/repo', messages: [message], showTurnChangedFiles: false, liveTail, hub,
            entry: { kind: 'ungrouped', key: 'msg:reply', message, isFirstRow: true },
        });
        useHiddenRows({ onHiddenRows: hidden ? onHiddenRows : undefined, listRef, takeHiddenRows, handle, liveTail, hub, onDrawn });
        return <Host />;
    };
    const root = createRoot(document.createElement('div'));
    const show = (hidden: boolean) => act(async () => root.render(
        <SyncProvider sdk={sdk} directory="/repo"><Activity mode={hidden ? 'hidden' : 'visible'}><Transcript hidden={hidden} /></Activity></SyncProvider>,
    ));
    await show(false);
    getSyncChildStores().ensureChild('/repo').setState({ message: { chat: [reply] }, part: { reply: [text] } });
    await show(false);
    expect(catchUpTranscript('chat')).toBe(true);
    await show(true);

    await act(async () => {
        rest();
        expect(block.textContent).toBe('');
        expect(catchUpTranscript('chat')).toBe(false);
    });
    expect(block.textContent).toBe('diff');
    expect(reported).toEqual(['diff']);
    expect(catchUpTranscript('chat')).toBe(true);
    await act(async () => root.unmount());
});
