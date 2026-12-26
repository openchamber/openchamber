import React, { act } from 'react';
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';

import { z } from 'zod';

import { installDom, type TestDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';

// The first case also loads the app's stores, which takes seconds on a busy machine.
setDefaultTimeout(30_000);

const directory = '/knowledge-pins';

type Pins = { notes: string[]; plans: string[] };
type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};

// Each request waits until the test answers it, so the order of answers is the test's.
let summaries: Array<{ sessionId: string; answer: Deferred<Pins> }> = [];
let pinWrites: Array<{ sessionId: string; answer: Deferred<Pins> }> = [];
let pinRefused = false;

const answer = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  if (url.pathname === '/api/session-knowledge/summary') {
    const pending = deferred<Pins>();
    summaries.push({ sessionId: url.searchParams.get('sessionId') ?? '', answer: pending });
    const pins = await pending.promise;
    return Response.json({
      notes: pins.notes.map((id) => ({ id, body: id, origin: null })),
      plans: pins.plans.map((id) => ({ id, title: id })),
      memory: { global: 0, project: 0 },
    });
  }
  if (url.pathname === '/api/session-knowledge/pin') {
    if (pinRefused) return Response.json({ error: 'offline' }, { status: 500 });
    const pending = deferred<Pins>();
    const body = z.object({ sessionId: z.string() }).parse(JSON.parse(String(input instanceof Request ? await input.text() : init?.body)));
    pinWrites.push({ sessionId: body.sessionId, answer: pending });
    return Response.json({ pins: await pending.promise });
  }
  if (url.pathname.endsWith('/home')) return Response.json({ home: '/home/test' });
  if (url.pathname.endsWith('/location')) return Response.json({ directory, project: { directory } });
  if (url.pathname === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
  if (url.pathname.includes('event')) return new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } });
  return Response.json([]);
};

let dom: TestDom;
let root: Root;
let pins: ReturnType<typeof import('./useSessionKnowledgePins').useSessionKnowledgePins> | null = null;
const load = async () => ({
  ...(await import('@/sync/session-ui-store')),
  ...(await import('@/stores/useSessionKnowledgeStore')),
  ...(await import('@/sync/sync-refs')),
});
let modules: Awaited<ReturnType<typeof load>>;
const session = (id: string): Session => ({
  id, projectID: 'project', directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
/** Lets answers arrive; with a condition, keeps going until it holds, because a busy machine reads a response body later. */
const flush = async (reached: () => boolean = () => true) => {
  const deadline = Date.now() + 5_000;
  for (let round = 0; round < 20 || (!reached() && Date.now() < deadline); round += 1) {
    await act(async () => { await new Promise((resolve) => setImmediate(resolve)); });
  }
};
const open = (sessionId: string) => act(async () => {
  modules.useSessionUIStore.setState({ currentSessionId: sessionId, currentSessionDirectory: directory });
});

beforeEach(async () => {
  dom = installDom(answer);
  summaries = [];
  pinWrites = [];
  pinRefused = false;
  const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
  const { useSessionKnowledgePins } = await import('./useSessionKnowledgePins');
  modules = await load();
  modules.resetSessionKnowledge();
  // A chat can only stay selected in a directory that belongs to a project.
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  useProjectsStore.setState({ projects: [{ id: 'knowledge-pins', path: directory }] });
  const Probe = () => {
    pins = useSessionKnowledgePins();
    return null;
  };
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<ParityProviders sessionId="A" directory={directory}><Probe /></ParityProviders>));
  await act(async () => modules.getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({ session: [session('A'), session('B')] }));
  await open('A');
  await flush(() => summaries.at(-1)?.sessionId === 'A');
});

afterEach(async () => {
  await act(async () => root.unmount());
  await act(async () => modules.getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({ session: [] }));
  modules.useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  await dom.restore();
});

test('a read that started before a pin does not undo it', async () => {
  const before = summaries.at(-1)!;
  let toggled: Promise<boolean> | undefined;
  act(() => { toggled = pins!.togglePin('plan', 'p1', true); });
  await flush(() => pinWrites.length > 0);
  pinWrites.at(-1)!.answer.resolve({ notes: [], plans: ['p1'] });
  await act(async () => { await toggled; });
  expect([...pins!.pinnedPlanIds]).toEqual(['p1']);

  // The read sent before the pin answers last, with the state before it.
  before.answer.resolve({ notes: [], plans: [] });
  await flush(() => pins!.pinnedPlanIds.has('p1'));
  expect([...pins!.pinnedPlanIds]).toEqual(['p1']);
});

test("a pin that finishes after a session switch leaves the new session's pins alone", async () => {
  summaries.at(-1)!.answer.resolve({ notes: [], plans: ['a1'] });
  await flush(() => pins!.pinnedPlanIds.has('a1'));
  let toggled: Promise<boolean> | undefined;
  act(() => { toggled = pins!.togglePin('plan', 'p2', true); });
  await flush(() => pinWrites.length > 0);
  const write = pinWrites.at(-1)!;

  await open('B');
  await flush(() => summaries.at(-1)?.sessionId === 'B');
  summaries.at(-1)!.answer.resolve({ notes: [], plans: ['b1'] });
  await flush(() => pins!.pinnedPlanIds.has('b1'));
  expect([...pins!.pinnedPlanIds]).toEqual(['b1']);

  write.answer.resolve({ notes: [], plans: ['a1', 'p2'] });
  await act(async () => { await toggled; });
  await flush(() => pins!.pinnedPlanIds.has('b1'));
  expect([...pins!.pinnedPlanIds]).toEqual(['b1']);

  // Back in the first session the pin made there is known without another read.
  const readsBefore = summaries.length;
  await open('A');
  await flush(() => pins!.pinnedPlanIds.size === 2);
  expect([...pins!.pinnedPlanIds].sort()).toEqual(['a1', 'p2']);
  expect(summaries.slice(readsBefore)).toHaveLength(0);
});

test('a write the server refuses changes nothing', async () => {
  summaries.at(-1)!.answer.resolve({ notes: ['n1'], plans: [] });
  await flush(() => pins!.pinnedNoteIds.has('n1'));
  pinRefused = true;

  let unpinned: boolean | undefined;
  await act(async () => { unpinned = await pins!.togglePin('note', 'n1', false); });

  expect(unpinned).toBe(false);
  expect([...pins!.pinnedNoteIds]).toEqual(['n1']);
});
