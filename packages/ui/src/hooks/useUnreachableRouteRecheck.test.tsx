import React, { act } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Root } from 'react-dom/client';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
let visibility: DocumentVisibilityState = 'visible';
let rechecks = 0;
let root: Root;
let setUnavailable: (unavailable: 'server' | 'opencode' | null) => Promise<void>;
let setReached: (reached: boolean) => void;
let mount: () => Promise<Root>;

const passSeconds = (seconds: number) => act(async () => { jest.advanceTimersByTime(seconds * 1_000); });

beforeAll(async () => {
  Object.defineProperty(dom.document, 'visibilityState', { configurable: true, get: () => visibility });
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    fetch: async () => new Response(null, { status: 404 }), IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const [{ createRoot }, { useUnreachableRouteRecheck }, { useServerAvailabilityStore }, { useConnectionRecoveryStore }] = await Promise.all([
    import('react-dom/client'), import('./useUnreachableRouteRecheck'), import('@/lib/serverAvailability'), import('@/components/connection/connectionRecovery'),
  ]);
  setUnavailable = (unavailable) => act(async () => useServerAvailabilityStore.setState({ unavailable }));
  setReached = (reached) => useConnectionRecoveryStore.setState({ reached });
  const recheck = async () => { rechecks += 1; };
  const Phone = () => {
    useUnreachableRouteRecheck(recheck);
    return null;
  };
  mount = async () => {
    const mounted = createRoot(document.createElement('div'));
    await act(async () => mounted.render(<Phone />));
    return mounted;
  };
});

afterAll(async () => {
  await dom.happyDOM.abort();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

beforeEach(async () => {
  visibility = 'visible';
  rechecks = 0;
  setReached(true);
  jest.useFakeTimers();
  root = await mount();
});

afterEach(async () => {
  await setUnavailable(null);
  await act(async () => root.unmount());
  setReached(false);
  jest.useRealTimers();
});

test('a server that stops answering is looked for at once and then every minute until it answers', async () => {
  await passSeconds(300);
  expect(rechecks).toBe(0);
  await setUnavailable('server');
  expect(rechecks).toBe(1);
  await passSeconds(60);
  expect(rechecks).toBe(2);
  await setUnavailable(null);
  await passSeconds(300);
  expect(rechecks).toBe(2);
});

test('nothing is asked in the background, nor when only OpenCode is down', async () => {
  await setUnavailable('opencode');
  await passSeconds(120);
  visibility = 'hidden';
  await setUnavailable('server');
  await passSeconds(120);
  expect(rechecks).toBe(0);
  visibility = 'visible';
  await passSeconds(60);
  expect(rechecks).toBe(1);
});

test('a server never reached in this launch is left to the start screens', async () => {
  await act(async () => setReached(false));
  await setUnavailable('server');
  await passSeconds(120);
  expect(rechecks).toBe(0);
});
