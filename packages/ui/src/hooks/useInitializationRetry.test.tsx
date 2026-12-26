import React, { act } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Root } from 'react-dom/client';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
let attempts = 0;
let exhausted = 0;
let answers = false;
let root: Root;
let show: (props: { wanted: boolean; maxAttempts?: number }) => Promise<void>;
let reset: () => void;

const passSeconds = async (seconds: number) => {
  for (let second = 0; second < seconds; second += 1) await act(async () => { jest.advanceTimersByTime(1_000); });
};

beforeAll(async () => {
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    fetch: async () => new Response(null, { status: 404 }), IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const [{ createRoot }, { useInitializationRetry }, { useConfigStore }] = await Promise.all([
    import('react-dom/client'), import('./useInitializationRetry'), import('@/stores/useConfigStore'),
  ]);
  const initializeApp = async () => {
    attempts += 1;
    if (answers) useConfigStore.setState({ isInitialized: true });
  };
  const onExhausted = () => { exhausted += 1; };
  const Start = ({ wanted, maxAttempts }: { wanted: boolean; maxAttempts?: number }) => {
    useInitializationRetry({ wanted, maxAttempts, onExhausted });
    return null;
  };
  reset = () => {
    useConfigStore.setState({ initializeApp, isInitialized: false });
    root = createRoot(document.createElement('div'));
  };
  show = (props) => act(async () => root.render(<Start {...props} />));
});

afterAll(async () => {
  await dom.happyDOM.abort();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

beforeEach(() => {
  attempts = 0;
  exhausted = 0;
  answers = false;
  jest.useFakeTimers();
  reset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

test('without a limit it keeps asking until the server answers, then stops', async () => {
  await show({ wanted: true });
  await passSeconds(120);
  expect(attempts).toBeGreaterThan(20);
  answers = true;
  await passSeconds(4);
  const settled = attempts;
  await passSeconds(60);
  expect(attempts).toBe(settled);
  expect(exhausted).toBe(0);
});

test('with a limit it reports once that the attempts ran out', async () => {
  await show({ wanted: true, maxAttempts: 10 });
  await passSeconds(120);
  expect(attempts).toBe(10);
  expect(exhausted).toBe(1);
});

test('it asks nothing while unwanted and starts again when wanted', async () => {
  await show({ wanted: true });
  await passSeconds(1);
  expect(attempts).toBe(1);
  await show({ wanted: false });
  await passSeconds(60);
  expect(attempts).toBe(1);
  await show({ wanted: true });
  await passSeconds(1);
  expect(attempts).toBe(2);
});
