import { afterAll, beforeAll, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { retryLaterPages, subscribeLaterPagesSync } from './later-pages-sync';
import { retryMachineLaterPages, subscribeNodeToolView } from '@/lib/nodeToolView';
import { nodeDirectoryKey } from '@/lib/locations/location';
import { useSessionUIStore } from './session-ui-store';
import { resetLaterPagesForRuntimeSwitch, setLaterPagesMachineRead, useLaterPages, useLaterPagesRead } from './later-pages';
import { getRuntimeKey } from '@/lib/runtime-switch';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });

const Reads: React.FC = () => React.createElement(
  React.Fragment,
  null,
  React.createElement('p', null, `${useLaterPagesRead('ses_1', false)}/${useLaterPagesRead('ses_1', true)}/${useLaterPagesRead('ses_other', true)}`),
  React.createElement('i', null, useLaterPages('ses_1').map((page) => page.callID).join(',')),
);

let host: HTMLElement;
let root: Root;
let answer: () => Response | Promise<Response>;
const reads = () => host.querySelector('p')?.textContent;
const shownPages = () => host.querySelector('i')?.textContent;
const ticks = async () => { for (let tick = 0; tick < 50; tick += 1) await Promise.resolve(); };
/** Holds each snapshot read until the test answers it, in the order the reads started. */
const holdReads = () => {
  const held: Array<(response: Response) => void> = [];
  answer = () => new Promise<Response>((resolve) => held.push(resolve));
  return held;
};
const openPage = (revision: number) => Response.json({ revision, pages: [{ sessionID: 'ses_1', callID: `call_${revision}`, status: 'open' }] });
const viewMachineSession = () => {
  const previous = useSessionUIStore.getState();
  useSessionUIStore.setState({ currentSessionId: 'ses_1', currentSessionDirectory: nodeDirectoryKey('0123456789ab', '/work') });
  const disconnect = subscribeNodeToolView();
  return async () => {
    await act(async () => disconnect());
    useSessionUIStore.setState({ currentSessionId: previous.currentSessionId, currentSessionDirectory: previous.currentSessionDirectory });
  };
};
const hydrate = async () => act(async () => {
  subscribeLaterPagesSync(getRuntimeKey())();
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
});
type SnapshotCall = { query: string; directory: string | null };
let snapshotCalls: SnapshotCall[];
let toolEvents: ReadableStreamDefaultController<Uint8Array> | undefined;
const sendToolEvent = (type: string) => toolEvents?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type, properties: {} })}\n\n`));
/** Like a real fetch, a held answer rejects when its request is aborted. */
const abortable = (signal: AbortSignal | null | undefined, held: Response | Promise<Response>): Promise<Response> => (
  new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    Promise.resolve(held).then(resolve, reject);
  })
);
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input), 'http://localhost');
  const signal = init?.signal;
  if (url.pathname.endsWith('/tool-events')) {
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        toolEvents = controller;
        signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true });
      },
    }), { headers: { 'content-type': 'text/event-stream' } });
  }
  if (url.pathname.includes('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
  if (url.pathname.endsWith('/render/later')) {
    snapshotCalls.push({ query: url.search, directory: new Headers(init?.headers).get('x-opencode-directory') });
    return abortable(signal, answer());
  }
  return new Response('{}', { status: 404 });
});

beforeAll(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
beforeEach(async () => {
  snapshotCalls = [];
  toolEvents = undefined;
  answer = () => Response.json({ revision: 1, pages: [] });
  await act(async () => {
    resetLaterPagesForRuntimeSwitch();
    root.render(React.createElement(Reads));
  });
});
afterAll(async () => {
  await act(async () => root.unmount());
  fetchSpy.mockRestore();
  browser.happyDOM.abort();
});

test('the host snapshot is loading until it is read, loaded after, and failed when a later read fails', async () => {
  expect(reads()).toBe('loading/loading/loading');
  await hydrate();
  expect(reads()).toBe('loaded/loading/loading');
  answer = () => new Response('no', { status: 503 });
  await hydrate();
  expect(reads()).toBe('failed/loading/loading');
  answer = () => Response.json({ revision: 2, pages: [] });
  await hydrate();
  expect(reads()).toBe('loaded/loading/loading');
});

test('an unreadable body is a failed read, not an empty snapshot', async () => {
  answer = () => Response.json({ revision: 'x' });
  await hydrate();
  expect(reads()).toBe('failed/loading/loading');
});

test('a runtime switch resets both reads; a machine session keeps its own read', async () => {
  await hydrate();
  await act(async () => setLaterPagesMachineRead('ses_1', 'loaded'));
  expect(reads()).toBe('loaded/loaded/loading');
  await act(async () => setLaterPagesMachineRead('ses_1', 'failed'));
  expect(reads()).toBe('loaded/failed/loading');
  await act(async () => setLaterPagesMachineRead('ses_1', 'loading'));
  expect(reads()).toBe('loaded/loading/loading');
  await act(async () => setLaterPagesMachineRead('ses_1', 'loaded'));
  await act(async () => setLaterPagesMachineRead('ses_1', 'loading'));
  expect(reads()).toBe('loaded/loaded/loading');
  await act(async () => setLaterPagesMachineRead('ses_1', null));
  expect(reads()).toBe('loaded/loading/loading');
  await act(async () => resetLaterPagesForRuntimeSwitch());
  expect(reads()).toBe('loading/loading/loading');
});

test('Retry reads the host snapshot again after a failure', async () => {
  answer = () => new Response('no', { status: 503 });
  await hydrate();
  expect(reads()).toBe('failed/loading/loading');
  answer = () => Response.json({ revision: 3, pages: [] });
  await act(async () => { await retryLaterPages(); });
  expect(reads()).toBe('loaded/loading/loading');
});

test('Retry reads a viewed machine session again; without a connection it does nothing', async () => {
  await act(async () => { await retryMachineLaterPages('ses_1'); });
  expect(reads()).toBe('loading/loading/loading');
  expect(snapshotCalls).toHaveLength(0);
  answer = () => new Response('no', { status: 503 });
  const leave = viewMachineSession();
  try {
    await act(async () => { await retryMachineLaterPages('ses_1'); });
    expect(reads()).toBe('loading/failed/loading');
    answer = () => Response.json({ revision: 4, pages: [] });
    await act(async () => { await retryMachineLaterPages('ses_1'); });
    expect(reads()).toBe('loading/loaded/loading');
    expect(snapshotCalls).toEqual(Array(3).fill({ query: '?sessionId=ses_1', directory: encodeURIComponent(nodeDirectoryKey('0123456789ab', '/work')) }));
  } finally {
    await leave();
  }
  await act(async () => { await retryMachineLaterPages('ses_1'); });
  expect(reads()).toBe('loading/loading/loading');
  expect(snapshotCalls).toHaveLength(3);
});

test('a host Retry that fails after a newer read succeeded does not hide the pages again', async () => {
  answer = () => new Response('no', { status: 503 });
  await hydrate();
  expect(reads()).toBe('failed/loading/loading');
  const held = holdReads();
  await act(async () => { void retryLaterPages(); });
  await act(async () => { subscribeLaterPagesSync(getRuntimeKey())(); await ticks(); });
  expect(held).toHaveLength(2);
  await act(async () => { held[1](openPage(5)); await ticks(); });
  expect([reads(), shownPages()]).toEqual(['loaded/loading/loading', 'call_5']);
  await act(async () => { held[0](new Response('no', { status: 503 })); await ticks(); });
  expect([reads(), shownPages()]).toEqual(['loaded/loading/loading', 'call_5']);
});

test('a machine Retry that fails after the stream-ready read succeeded does not hide the pages again', async () => {
  answer = () => new Response('no', { status: 503 });
  const leave = viewMachineSession();
  try {
    await act(async () => { await retryMachineLaterPages('ses_1'); });
    expect(reads()).toBe('loading/failed/loading');
    const held = holdReads();
    await act(async () => { void retryMachineLaterPages('ses_1'); });
    await act(async () => { sendToolEvent('openchamber:event-stream-ready'); await ticks(); });
    expect(held).toHaveLength(2);
    await act(async () => { held[1](openPage(5)); await ticks(); });
    expect([reads(), shownPages()]).toEqual(['loading/loaded/loading', 'call_5']);
    await act(async () => { held[0](new Response('no', { status: 503 })); await ticks(); });
    expect([reads(), shownPages()]).toEqual(['loading/loaded/loading', 'call_5']);
  } finally {
    await leave();
  }
});

test('a machine whose tool stream never becomes ready still reads its pages once', async () => {
  answer = () => openPage(5);
  const leave = viewMachineSession();
  try {
    await act(async () => { await ticks(); });
    expect(snapshotCalls).toHaveLength(1);
    expect([reads(), shownPages()]).toEqual(['loading/loaded/loading', 'call_5']);
  } finally {
    await leave();
  }
});

test('a first machine read that never answers fails after 15 seconds without a ready stream, and the next ready reads again', async () => {
  answer = () => new Promise<Response>(() => undefined);
  jest.useFakeTimers();
  const leave = viewMachineSession();
  try {
    await act(async () => { jest.advanceTimersByTime(14_999); await ticks(); });
    expect(reads()).toBe('loading/loading/loading');
    await act(async () => { jest.advanceTimersByTime(1); await ticks(); });
    expect(reads()).toBe('loading/failed/loading');
    answer = () => openPage(5);
    await act(async () => { sendToolEvent('openchamber:event-stream-ready'); await ticks(); });
    expect([reads(), shownPages()]).toEqual(['loading/loaded/loading', 'call_5']);
  } finally {
    jest.useRealTimers();
    await leave();
  }
});
