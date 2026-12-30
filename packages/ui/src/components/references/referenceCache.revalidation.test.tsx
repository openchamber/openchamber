import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { createListCache, createValueCache, revalidateReferences, useCachedList, useCachedValue, type CachedValue, type ListPage, type PageRead } from './referenceCache';

test('a mounted list checks its age again on revalidation and refreshes only when old', async () => {
    const dom = new Window({ url: 'http://localhost' });
    const globals = { window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true };
    for (const [name, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    const { createRoot } = await import('react-dom/client');

    let clock = 0;
    const same = (item: string) => item;
    const cache = createListCache<string>(same, 40, () => clock);
    let calls = 0;
    const fetchPage = async (): Promise<ListPage<string>> => {
        calls += 1;
        return { kind: 'page', items: [`read ${calls}`], cursor: null, hasMore: false };
    };
    let shown: string[] = [];
    const Probe = () => {
        shown = useCachedList(cache, 'k', fetchPage).items;
        return null;
    };

    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(<Probe />); });
    expect(shown).toEqual(['read 1']);

    await act(async () => { revalidateReferences(); });
    expect(calls).toBe(1);

    clock = 5 * 60_000;
    await act(async () => { revalidateReferences(); });
    expect(calls).toBe(2);
    expect(shown).toEqual(['read 2']);

    await act(async () => { root.unmount(); });
});

test('a list and a value that are not asked for keep the same empty result on every render', async () => {
    const dom = new Window({ url: 'http://localhost' });
    const globals = { window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true };
    for (const [name, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    const { createRoot } = await import('react-dom/client');

    const lists = createListCache<string>((item) => item);
    const values = createValueCache<string>();
    const renders: Array<{ items: string[]; pageReads: PageRead[]; value: CachedValue<string> }> = [];
    const Probe = () => {
        const { items, pageReads } = useCachedList(lists, null, async () => ({ kind: 'unavailable', reason: 'no-repo' }));
        const value = useCachedValue(values, null, async () => 'read');
        renders.push({ items, pageReads, value });
        return null;
    };

    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(<Probe />); });
    await act(async () => { root.render(<Probe />); });

    const first = renders[0];
    const last = renders[renders.length - 1];
    expect(renders.length).toBeGreaterThan(1);
    expect(last.items).toBe(first.items);
    expect(last.pageReads).toBe(first.pageReads);
    expect(last.value).toBe(first.value);

    await act(async () => { root.unmount(); });
});
