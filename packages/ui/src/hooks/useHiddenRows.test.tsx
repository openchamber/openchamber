import { expect, test } from 'bun:test';
import { Activity, act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { MessageListHandle } from '@/components/chat/timeline/types';

const dom = new Window({ url: 'http://localhost/' });
const idle: Array<() => void> = [];
Object.assign(globalThis, { window: dom, document: dom.document, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(dom, { requestIdleCallback: (run: (deadline: { timeRemaining: () => number }) => void) => idle.push(() => run({ timeRemaining: () => 10 })), cancelIdleCallback: (handle: number) => { idle[handle - 1] = () => {}; } });
const { useHiddenRows } = await import('./useHiddenRows');
const { IslandHub } = await import('@/components/chat/engine/native/islandHub');
const { createLiveTailStore } = await import('@/components/chat/timeline/liveTailStore');

test('a hidden transcript takes its latest rows in idle time, and a shown one does not', async () => {
    const applied: string[] = [];
    const hub = new IslandHub();
    const liveTail = createLiveTailStore();
    // SAFETY: the hook only passes the handle on.
    const handle = {} as MessageListHandle;
    const Transcript = ({ rows, hidden }: { rows: string; hidden: boolean }) => {
        useHiddenRows({
            onHiddenRows: hidden ? () => {} : undefined,
            listRef: { current: { getState: () => { throw new Error('unused'); }, getScrollableNode: () => null, scrollToEnd: () => {}, scrollToOffset: () => {}, scrollToIndex: () => {} } },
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
    const rest = () => { for (const run of idle.splice(0)) run(); };
    await show('first', false);
    rest();
    expect(applied).toEqual([]);
    await show('second', true);
    await show('third', true);
    rest();
    expect(applied).toEqual(['third']);
    await act(async () => root.unmount());
});
