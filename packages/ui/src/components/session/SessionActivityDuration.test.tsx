import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nProvider } from '@/lib/i18n';
import { useSessionActivityTimingStore } from '@/sync/session-activity-timing';
import { SessionActivityDuration } from './SessionActivityDuration';

const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;
let host: HTMLElement;
let commits: number;

const render = (props: { running: boolean; className?: string }) => act(async () => root.render(
  <I18nProvider>
    <React.Profiler id="duration" onRender={() => { commits += 1; }}><SessionActivityDuration sessionId="ses_a" {...props} /></React.Profiler>
  </I18nProvider>,
));
const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const shown = () => host.querySelector('span');

beforeEach(async () => {
  const dom = new Window({ url: 'http://localhost' });
  const globals = { window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  jest.useFakeTimers();
  commits = 0;
  useSessionActivityTimingStore.setState({ startedAt: new Map([['ses_a', Date.now() - 58_000]]), settledMs: new Map([['ses_a', 5000]]) });
  host = document.createElement('div');
  root = createRoot(host);
  await render({ running: true });
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  useSessionActivityTimingStore.setState({ startedAt: new Map(), settledMs: new Map() });
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  originals.clear();
});

test('a running time counts without rendering, in its text and its description', async () => {
  expect(shown()?.textContent).toBe('58s');
  const before = commits;
  await advance(3000);
  expect(shown()?.textContent).toBe('1m 1s');
  expect(shown()?.title).toContain('1m 1s');
  expect(shown()?.getAttribute('aria-label')).toBe(shown()?.title);
  expect(commits).toBe(before);
});

test('a render of the row keeps the time that is showing, and the end of the turn replaces it', async () => {
  await advance(3000);
  await render({ running: true, className: 'wide' });
  expect(shown()?.textContent).toBe('1m 1s');
  await act(async () => useSessionActivityTimingStore.setState({ startedAt: new Map([['ses_a', Date.now() - 10_000]]) }));
  expect(shown()?.textContent).toBe('10s');
  await render({ running: false });
  expect(shown()?.textContent).toBe('5s');
});
