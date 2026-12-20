import { afterEach, beforeEach, expect, jest, setSystemTime, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { busyTitle } from './toolDom';

let animatedBefore: boolean;
const originals = new Map<string, PropertyDescriptor | undefined>();
const rows: Array<ReturnType<typeof busyTitle>> = [];

beforeEach(() => {
    const dom = new Window({ url: 'http://localhost' });
    const globals = { window: dom, document: dom.document, navigator: dom.navigator };
    for (const [name, value] of Object.entries(globals)) {
        originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    animatedBefore = useSessionDisplayStore.getState().animatedActivityIndicators;
    useSessionDisplayStore.setState({ animatedActivityIndicators: true });
    jest.useFakeTimers();
    setSystemTime(0);
});

afterEach(() => {
    rows.splice(0).forEach((row) => row.dispose());
    jest.useRealTimers();
    setSystemTime();
    useSessionDisplayStore.setState({ animatedActivityIndicators: animatedBefore });
    for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
    originals.clear();
});

const shimmering = (node: HTMLElement) => node.hasAttribute('data-oc-shimmer');

const title = () => {
    const node = document.createElement('span');
    const busy = busyTitle(node);
    rows.push(busy);
    return { node, busy };
};

test('a running tool title shimmers and keeps it until its minimum has passed', () => {
    const { node, busy } = title();
    busy.update(true, 'title', 300);
    expect(shimmering(node)).toBe(true);

    busy.update(false, 'title', 300);
    jest.advanceTimersByTime(299);
    expect(shimmering(node)).toBe(true);

    jest.advanceTimersByTime(1);
    expect(shimmering(node)).toBe(false);
});

test('a paused surface stops the shimmer and resuming brings it back while the tool still runs', () => {
    const { node, busy } = title();
    busy.update(true, 'title', 300);
    busy.update(true, 'title', 300, true);
    expect(shimmering(node)).toBe(false);

    busy.update(true, 'title', 300, false);
    expect(shimmering(node)).toBe(true);
});

test('removing a running row clears its shimmer and stops the clock', () => {
    const clearInterval = spyOn(window, 'clearInterval');
    const { node, busy } = title();
    busy.update(true, 'title', 300);
    expect(shimmering(node)).toBe(true);

    busy.dispose();
    expect(shimmering(node)).toBe(false);
    expect(clearInterval.mock.calls.length).toBe(1);
    clearInterval.mockRestore();
});
