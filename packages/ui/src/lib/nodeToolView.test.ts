import { afterEach, expect, jest, test } from 'bun:test';
import { applyWaitingPageEvent, resetGlobalBlockingRequests, useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { subscribeNodeToolView } from './nodeToolView';
import { subscribeOpenchamberEvents } from './openchamberEvents';

const MACHINE = '/nodes/a1b2c3d4e5f6/home/me/repo';
const originalFetch = globalThis.fetch;
const ready = new TextEncoder().encode(`data: ${JSON.stringify({ type: 'openchamber:event-stream-ready', properties: {} })}\n\n`);
const waitingPageIds = () => useGlobalBlockingRequestsStore.getState().bySession.get('m')?.pages.map((page) => page.id) ?? [];
const flushMicrotasks = async (): Promise<void> => {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
  resetGlobalBlockingRequests();
});

test('an older machine\'s page list that a dropped tool view connection was still reading stops once the view reconnects', async () => {
  jest.useFakeTimers();
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const statusReads: ((complete: boolean, pages: { id: string; title: string }[]) => void)[] = [];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('/tool-events')) {
      return new Response(new ReadableStream<Uint8Array>({ start: (controller) => { streams.push(controller); } }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.includes('/api/sessions/status')) {
      return new Promise<Response>((resolve) => statusReads.push((complete, pages) => resolve(Response.json({
        sessions: {}, pending: { m: { permissions: [], forms: [], pages: pages.map((page) => ({ ...page, sessionID: 'm' })) } }, complete, serverTime: 0, machine: 'a1b2c3d4e5f6',
      }))));
    }
    return new Response(null, { status: 404 });
  }, originalFetch);

  useSessionUIStore.setState({ currentSessionId: 'm', currentSessionDirectory: MACHINE });
  const stop = subscribeNodeToolView();
  try {
    await flushMicrotasks();
    streams[0]!.enqueue(ready);
    await flushMicrotasks();
    statusReads[0]!(false, []);
    await flushMicrotasks();
    streams[0]!.close();
    await flushMicrotasks();
    jest.advanceTimersByTime(500);
    await flushMicrotasks();
    streams[1]!.enqueue(ready);
    await flushMicrotasks();
    expect(statusReads.length).toBe(2);
    statusReads[1]!(true, [{ id: 'call_2', title: 'API token' }]);
    await flushMicrotasks();

    for (let second = 0; second < 60; second += 1) {
      jest.advanceTimersByTime(1_000);
      await flushMicrotasks();
    }

    expect(statusReads.length).toBe(2);
    expect(waitingPageIds()).toEqual(['call_2']);
  } finally {
    stop();
  }
});

const statusAnswers: [string, { machine?: string }, string[]][] = [
  ['an older hub answers the status read itself: the wait heard live stays', {}, ['call_1']],
  ['the machine confirms it waits on nothing: the settled wait goes', { machine: 'a1b2c3d4e5f6' }, []],
];
for (const [name, origin, expected] of statusAnswers) test(name, async () => {
  let statusReads = 0;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('/tool-events')) {
      return new Response(new ReadableStream<Uint8Array>({ start: (controller) => { controller.enqueue(ready); } }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.includes('/api/sessions/status')) {
      statusReads += 1;
      return Response.json({ sessions: {}, pending: {}, complete: true, serverTime: 0, ...origin });
    }
    return new Response(null, { status: 404 });
  }, originalFetch);
  applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 'm', directory: MACHINE, page: { id: 'call_1', title: 'API token' } } }, () => MACHINE);

  useSessionUIStore.setState({ currentSessionId: 'm', currentSessionDirectory: MACHINE });
  jest.useFakeTimers();
  const stop = subscribeNodeToolView();
  try {
    await flushMicrotasks();
    await flushMicrotasks();
    expect(statusReads).toBe(1);
    expect(waitingPageIds()).toEqual(expected);
  } finally {
    stop();
  }
});

test('a browser request that comes through the tool view reaches the window with how long its machine waits for the answer', async () => {
  const request = { type: 'openchamber:browser-control-request', properties: {
    requestId: 'req-1', action: 'browser.click', parameters: { selector: '#go' },
    context: { directory: '/home/me/repo', sessionId: 'm' }, timeoutMs: 20_000, preferredConnectionId: null,
  } };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('/tool-events')) {
      return new Response(new ReadableStream<Uint8Array>({ start: (controller) => { controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(request)}\n\n`)); } }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response(null, { status: 404 });
  }, originalFetch);
  const received: { action: string; directory: string | null; timeoutMs: number | null }[] = [];
  const unsubscribe = subscribeOpenchamberEvents((event) => {
    if (event.type === 'browser-control-request') received.push({ action: event.action, directory: event.context.directory, timeoutMs: event.timeoutMs });
  });

  useSessionUIStore.setState({ currentSessionId: 'm', currentSessionDirectory: MACHINE });
  jest.useFakeTimers();
  const stop = subscribeNodeToolView();
  try {
    for (let attempt = 0; attempt < 10 && received.length === 0; attempt += 1) await flushMicrotasks();
    expect(received).toEqual([{ action: 'browser.click', directory: MACHINE, timeoutMs: 20_000 }]);
  } finally {
    stop();
    unsubscribe();
  }
});
