import React, { act } from 'react';
import { afterEach, expect, spyOn, test } from 'bun:test';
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
const row = (id: string, enabled: boolean, rules: Partial<ReturnType<typeof rulesOf>> & { folders?: string[] } = {}) => ({
  id, name: id, icon: 'apps', entry: 'panel/index.html', enabled, capabilities: { requested: ['links'], granted: ['links'] }, ...rules,
});
const rulesOf = (key: string) => ({
  links: { action: 'open', keys: [key], urls: { origin: 'https://tasks.test', identifierPattern: '^[A-Z]+-\\d{1,16}$', patterns: [{ path: '^/job/([A-Z]+-\\d{1,16})$' }], itemTemplate: null } },
  tools: [{ match: 'tasks_*', name: key, icon: 'tool.svg' }],
  providerLogos: { acme: 'acme.svg' },
});

// Real hooks, event module and stores; only the browser's stream and the hub's answer are fixtures.
let served: ReturnType<typeof row>[] = [];
let reads = 0;
let status = 200;
const files: string[] = [];
const dom = new Window({ url: 'http://machine.test' });
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const { pathname } = new URL(address, 'http://machine.test');
  if (pathname === `/api/openchamber/nodes/${NODE}/guests/tasks/file`) {
    files.push(String(init?.body));
    return new Response('<svg/>', { headers: { 'x-openchamber-file-type': 'image/svg+xml' } });
  }
  if (pathname !== `/api/openchamber/nodes/${NODE}/guests`) return new Promise<Response>(() => undefined);
  reads += 1;
  return Response.json({ guests: served }, { status });
});
afterEach(() => setGuestScopePaths([]));

const { createRoot } = await import('react-dom/client');
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { useGuestScopeOf } = await import('@/hooks/useGuestScopeSync');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { setGuestScopePaths } = await import('./folders');
const { useGuestLinkRules } = await import('./links');
const { useGuestToolPresentation } = await import('./tool-presentation');
const { GuestMachine } = await import('./GuestMachine');
const { guestInWindow, machineGuestOfMode, useMachineGuestsSync, useMachineGuestSurfaces } = await import('./machine-store');
const { pluginModeFromId } = await import('@/lib/surfaces/modes');
const { guestPanelInstallationKey, useGuestItemStore } = await import('./item-store');
const { openDetachedGuestSurface } = await import('./open-surface');
const { contextWindowRuntimeKey } = await import('@/lib/contextWindow/runtime');
const { useContextWindowStore } = await import('@/lib/contextWindow/store');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { parseGuestCatalogJson } = await import('./parse');
const { useGuestsStore } = await import('./store');
const { useOpenTrackerItem } = await import('@/components/sourceBoard/openTrackerItem');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { runGuestLink } = await import('@/components/chat/markdown/guestLinkClick');
const { ProviderLogo } = await import('@/components/ui/ProviderLogo');

const markMachine = (reach: string) => applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach, projects: [] }]));

test('a machine shows its extensions on its own sessions, and one it may have paused leaves at once', async () => {
  served = [row('print-queue', true, { folders: ['/home/shop/app'] }), { ...row('notes', true), icon: 'constructor' }];
  let shown: string[] = [];
  const worktreeDir = `/nodes/${NODE}/home/shop/.local/share/opencode/worktree/abc/fix`;
  function Probe({ directory = null, sessionId = null }: { directory?: string | null; sessionId?: string | null }) {
    const paths = useGuestScopeOf(directory, sessionId);
    React.useLayoutEffect(() => setGuestScopePaths(paths), [paths]);
    useMachineGuestsSync();
    shown = useMachineGuestSurfaces().map((surface) => `${surface.mode} ${surface.label}${surface.iconSrc ?? ''}`);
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

  const id = `node:${NODE}:print-queue`;
  useGuestsStore.setState({ status: 'ready', runtimeKey: getRuntimeKey() });
  useContextWindowStore.setState({ followedDirectory: worktreeDir });
  const opening = openDetachedGuestSurface({
    kind: 'guest-open-surface', requestId: 'request', ownerId: 'window', directory: worktreeDir,
    runtimeKey: contextWindowRuntimeKey(), expiresAt: Date.now() + 1000,
    destination: {
      guestId: id, item: { kind: 'link', identifier: 'PRINT-1' },
      installationKey: guestPanelInstallationKey({}),
    },
  });

  const worktreeSession = { id: 'wt', title: 'wt', directory: worktreeDir, projectID: 'p', time: { created: 1, updated: 1 } };
  await act(async () => {
    useGlobalSessionsStore.setState(JSON.parse(JSON.stringify({ activeSessions: [worktreeSession] })));
    useGlobalSessionsStore.setState({ entityById: new Map(useGlobalSessionsStore.getState().activeSessions.map((entry) => [entry.id, entry])) });
    root.render(<Probe directory={worktreeDir} sessionId="wt" />);
  });
  expect(shown).toEqual([`plugin:node:${NODE}:print-queue print-queue · Shop`, `plugin:node:${NODE}:notes notes · Shop`]);

  useGuestItemStore.getState().pendingItemByGuest[id]?.finish?.('delivered');
  expect(await opening).toEqual({ ok: true });
  useContextWindowStore.setState({ followedDirectory: null });

  served = [row('print-queue', false, { folders: ['/home/shop/app'] }), row('notes', true)];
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

test('a chat reads links, tool cards and logos from the extensions of its own computer', async () => {
  const seen: Record<string, { links: string[][]; tool: (string | undefined)[] | null; icon?: string }> = {};
  let openAttachment: ReturnType<typeof useOpenTrackerItem> = () => 'app';
  function Chat({ name }: { name: string }) {
    const tool = useGuestToolPresentation('tasks_list');
    seen[name] = { links: useGuestLinkRules().map(({ guestId, keys }) => [guestId, ...keys]), tool: tool && [tool.guestId, tool.name], icon: tool?.iconSrc };
    openAttachment = useOpenTrackerItem();
    return <ProviderLogo providerId="acme" />;
  }
  const here = { links: [['tasks', 'HERE']], tool: ['tasks', 'HERE'], icon: undefined };
  const machine = `node:${NODE}:tasks`;
  const there = { links: [[machine, 'THERE']], tool: [machine, 'THERE'], icon: `data:image/svg+xml,${encodeURIComponent('<svg/>')}` };
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const until = async (reached: () => boolean) => {
    for (let round = 0; round < 50 && !reached(); round += 1) await act(async () => {});
  };
  const logo = JSON.stringify({ path: 'acme.svg', logo: 'dark' });
  useGuestsStore.setState({ guests: parseGuestCatalogJson(JSON.stringify({ guests: [row('tasks', true, rulesOf('HERE'))] }))?.guests });
  served = [row('tasks', true, rulesOf('THERE'))];
  files.length = 0;
  await act(async () => root.render(<>
    <GuestMachine nodeId={null}><Chat name="here" /></GuestMachine>
    <GuestMachine nodeId={NODE}><Chat name="there" /></GuestMachine>
    <Chat name="outside" />
  </>));
  await until(() => guestInWindow(machine)?.icons?.['tool.svg'] !== undefined && files.includes(logo));
  expect(seen).toEqual({ here, there, outside: here });
  expect(files).toContain(logo);

  const folder = `/nodes/${NODE}/home/shop/app`;
  await act(async () => setGuestScopePaths([folder]));
  expect(runGuestLink({ guestId: machine, action: 'open', identifier: 'THERE-1' }, 'identifier', folder, (key) => key)).toBe(true);
  expect(Object.keys(useGuestItemStore.getState().pendingItemByGuest)).toEqual([machine]);
  expect(runGuestLink({ guestId: 'tasks', action: 'open', identifier: 'HERE-1' }, 'link', folder, (key) => key)).toBe(false);
  useDirectoryStore.setState({ currentDirectory: folder });
  expect(openAttachment('https://tasks.test/job/JOB-2', '/Users/me/app')).toBe('browser');
  expect(openAttachment('https://tasks.test/job/JOB-2', folder)).toBe('guest-panel');

  status = 502;
  await act(async () => EventSourceFixture.instances.at(-1)?.emit('openchamber:node-guests-changed', { nodeId: NODE }));
  await until(() => machineGuestOfMode(pluginModeFromId(machine)) === null);
  expect(machineGuestOfMode(pluginModeFromId(machine))).toBeNull();
  expect(seen.there).toEqual(there);
  await act(async () => markMachine('unreachable'));
  expect(seen.there).toEqual(there);

  status = 200;
  served = [row('tasks', false, rulesOf('THERE'))];
  await act(async () => markMachine('online'));
  await until(() => guestInWindow(machine)?.enabled === false);
  expect(seen).toEqual({ here, there: { links: [], tool: null, icon: undefined }, outside: here });
  await act(async () => root.unmount());
});
