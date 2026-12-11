import React, { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

class EventSourceFixture {
  static CLOSED = 2;
  static instances: EventSourceFixture[] = [];
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.instances.push(this); }
  close() { this.readyState = EventSourceFixture.CLOSED; }
  emit(type: string, properties: Record<string, string>) { this.onmessage?.({ data: JSON.stringify({ type, properties }) }); }
}

const NODE = 'a1b2c3d4e5f6';
const row = (id: string, enabled: boolean, folders?: string[]) => ({
  id, name: id, icon: 'apps', entry: 'panel/index.html', enabled, ...(folders && { folders }), capabilities: { requested: [], granted: [] },
});

// Real hooks, event module and stores; only the browser's stream and the hub's answer are fixtures.
test('a machine shows its extensions on its own sessions, and one it may have paused leaves at once', async () => {
  const dom = new Window({ url: 'http://machine.test' });
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
  })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  let served = [row('print-queue', true, ['/home/shop/app']), row('notes', true)];
  let reads = 0;
  let status = 200;
  spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(address, 'http://machine.test').pathname !== `/api/openchamber/nodes/${NODE}/guests`) return new Promise<Response>(() => undefined);
    reads += 1;
    return Response.json({ guests: served }, { status });
  });
  const { createRoot } = await import('react-dom/client');
  const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
  const { useGuestScopeOf } = await import('@/hooks/useGuestScopeSync');
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const { setGuestScopePaths } = await import('./folders');
  const { useMachineGuestsSync, useMachineGuestSurfaces } = await import('./machine-store');
  let shown: string[] = [];
  const worktreeDir = `/nodes/${NODE}/home/shop/.local/share/opencode/worktree/abc/fix`;
  function Probe({ directory = null, sessionId = null }: { directory?: string | null; sessionId?: string | null }) {
    const paths = useGuestScopeOf(directory, sessionId);
    React.useLayoutEffect(() => setGuestScopePaths(paths), [paths]);
    useMachineGuestsSync();
    shown = useMachineGuestSurfaces().map((surface) => `${surface.mode} ${surface.label}`);
    return null;
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const emit = (nodeId: string) => act(async () => EventSourceFixture.instances[0].emit('openchamber:node-guests-changed', { nodeId }));
  applyNodeMarks(parseNodeMarks([{
    id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online',
    projects: [{ directory: `/nodes/${NODE}/home/shop/app`, path: '/home/shop/app', name: 'app', worktrees: [worktreeDir] }],
  }]));
  await act(async () => root.render(<Probe />));
  expect([reads, shown]).toEqual([0, []]);

  const worktreeSession = { id: 'wt', title: 'wt', directory: worktreeDir, projectID: 'p', time: { created: 1, updated: 1 } };
  await act(async () => {
    useGlobalSessionsStore.setState(JSON.parse(JSON.stringify({ activeSessions: [worktreeSession] })));
    useGlobalSessionsStore.setState({ entityById: new Map(useGlobalSessionsStore.getState().activeSessions.map((entry) => [entry.id, entry])) });
    root.render(<Probe directory={worktreeDir} sessionId="wt" />);
  });
  expect(shown).toEqual([`plugin:node:${NODE}:print-queue print-queue · Shop`, `plugin:node:${NODE}:notes notes · Shop`]);

  served = [row('print-queue', false, ['/home/shop/app']), row('notes', true)];
  await emit('ffffffffffff');
  expect(shown).toHaveLength(2);
  await emit(NODE);
  expect(shown).toEqual([`plugin:node:${NODE}:notes notes · Shop`]);

  status = 502;
  await emit(NODE);
  expect(shown).toEqual([]);
  status = 200;
  await emit(NODE);
  expect(shown).toHaveLength(1);

  await act(async () => root.render(<Probe directory="/Users/me/app" />));
  expect(shown).toEqual([]);
  await act(async () => root.unmount());
});
