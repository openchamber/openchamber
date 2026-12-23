import { afterAll, beforeAll, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { subscribeLaterPagesSync } from './later-pages-sync';
import { subscribeNodeToolView } from '@/lib/nodeToolView';
import { nodeDirectoryKey } from '@/lib/locations/location';
import { useSessionUIStore } from './session-ui-store';
import { resetLaterPagesForRuntimeSwitch, useLaterPage } from './later-pages';
import { getRuntimeKey } from '@/lib/runtime-switch';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });

const Reads: React.FC = () => React.createElement('i', null, useLaterPage('ses_1', 'call_5')?.callID);

let host: HTMLElement;
let root: Root;
let answer: () => Response | Promise<Response>;
const shownPages = () => host.querySelector('i')?.textContent;
const ticks = async () => { for (let tick = 0; tick < 50; tick += 1) await Promise.resolve(); };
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
let snapshotSignals: Array<AbortSignal | null | undefined>;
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
    snapshotSignals.push(signal);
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
  snapshotSignals = [];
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

test('failed and malformed snapshots preserve a page until the host confirms it closed', async () => {
  answer = () => openPage(5);
  await hydrate();
  expect(shownPages()).toBe('call_5');
  answer = () => new Response(null, { status: 503 });
  await hydrate();
  expect(shownPages()).toBe('call_5');
  answer = () => Response.json({ revision: 6 });
  await hydrate();
  expect(shownPages()).toBe('call_5');
  answer = () => Response.json({ revision: 6, pages: [] });
  await hydrate();
  expect(shownPages()).toBe('');
});

test('a machine whose tool stream never becomes ready still reads its pages once', async () => {
  answer = () => openPage(5);
  const leave = viewMachineSession();
  try {
    await act(async () => { await ticks(); });
    expect(snapshotSignals).toHaveLength(1);
    expect(shownPages()).toBe('call_5');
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
    expect(snapshotSignals[0]?.aborted).toBe(false);
    await act(async () => { jest.advanceTimersByTime(1); await ticks(); });
    expect(snapshotSignals[0]?.aborted).toBe(true);
    answer = () => openPage(5);
    await act(async () => { sendToolEvent('openchamber:event-stream-ready'); await ticks(); });
    expect(shownPages()).toBe('call_5');
  } finally {
    jest.useRealTimers();
    await leave();
  }
});
