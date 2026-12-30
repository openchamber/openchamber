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
const row = (id: string, enabled: boolean, rules: Partial<ReturnType<typeof rulesOf>> & {
  folders?: string[];
  statusEntry?: string;
  statusSource?: { path: string; interval: number };
  statusTitle?: string;
  statusHeight?: number;
  statusDefaultExpanded?: boolean;
  statusRequiresProject?: boolean;
} = {}) => ({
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
const localPngReads: string[] = [];
let lastLocalPngVersion: string | null = null;
const dom = new Window({ url: 'http://machine.test' });
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const { pathname, searchParams } = new URL(address, 'http://machine.test');
  if (pathname.startsWith('/api/guests/tasks/art/') && pathname.endsWith('.png')) {
    localPngReads.push(pathname);
    lastLocalPngVersion = searchParams.get('v');
    return new Response('fixture image', { headers: { 'content-type': 'image/png' } });
  }
  if (pathname === `/api/openchamber/nodes/${NODE}/guests/tasks/file`) {
    files.push(String(init?.body));
    if (String(init?.body) === JSON.stringify({ path: 'art/there.png' })) {
      return new Response('fixture image', { headers: { 'x-openchamber-file-type': 'image/png' } });
    }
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
const { useGuestStatusSections } = await import('@/hooks/useGuestSurfaces');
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
const { useLeadIconPacks } = await import('./lead-icon-packs');
const { findLeadIcon } = await import('@/lib/leadIconPack');
const { LeadAvatarIcon } = await import('@/components/session/LeadAvatarIcon');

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

test('a machine lists its Work Status extensions on its own sessions and the hub lists its own again on a hub session', async () => {
  const machineDirectory = `/nodes/${NODE}/home/shop/app`;
  const localCatalog = parseGuestCatalogJson(JSON.stringify({ guests: [
    { ...row('monitor', true, { statusSource: { path: '/status', interval: 30_000 }, statusTitle: 'Resources' }), capabilities: { requested: [], granted: [] } },
  ] }));
  useGuestsStore.setState({ guests: localCatalog?.guests ?? [], status: 'ready', runtimeKey: getRuntimeKey() });
  served = [
    row('quota-display', true, { statusEntry: 'status/index.html', statusTitle: 'Quotas', statusHeight: 140, statusDefaultExpanded: false }),
    row('monitor', true, { statusSource: { path: '/monitor', interval: 60_000 }, statusTitle: 'Monitor', statusRequiresProject: true }),
  ];
  let sections: Array<{ id: string; title?: string; entry?: string; source?: { path: string; interval: number }; height?: number; expanded?: boolean; requiresProject?: boolean }> = [];
  function Probe({ directory }: { directory: string }) {
    const paths = useGuestScopeOf(directory, null);
    React.useLayoutEffect(() => setGuestScopePaths(paths), [paths]);
    useMachineGuestsSync();
    sections = useGuestStatusSections().map((guest) => ({
      id: guest.id,
      title: guest.statusTitle,
      entry: guest.statusEntry,
      source: guest.statusSource,
      height: guest.statusHeight,
      expanded: guest.statusDefaultExpanded,
      requiresProject: guest.statusRequiresProject,
    }));
    return null;
  }
  await act(async () => applyNodeMarks(parseNodeMarks([{
    id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online',
    projects: [{ directory: machineDirectory, path: '/home/shop/app', name: 'app', worktrees: [] }],
  }])));
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  try {
    await act(async () => root.render(<Probe directory={machineDirectory} />));
    for (let round = 0; round < 50 && !sections.some((section) => section.id === `node:${NODE}:quota-display`); round += 1) await act(async () => {});
    expect(sections).toEqual([
      {
        id: `node:${NODE}:quota-display`, title: 'Quotas · Shop', entry: 'status/index.html', source: undefined,
        height: 140, expanded: false, requiresProject: undefined,
      },
      {
        id: `node:${NODE}:monitor`, title: 'Monitor · Shop', entry: undefined, source: { path: '/monitor', interval: 60_000 },
        height: undefined, expanded: undefined, requiresProject: true,
      },
    ]);
    expect(sections.some((section) => section.id === 'monitor')).toBe(false);

    await act(async () => root.render(<Probe directory="/Users/me/app" />));
    expect(sections).toEqual([
      {
        id: 'monitor', title: 'Resources', entry: undefined, source: { path: '/status', interval: 30_000 },
        height: undefined, expanded: undefined, requiresProject: undefined,
      },
    ]);
  } finally {
    await act(async () => root.unmount());
  }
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
  useDirectoryStore.setState({ currentDirectory: folder });
  expect(runGuestLink({ guestId: machine, action: 'open', identifier: 'THERE-1' }, 'identifier', (key) => key)).toBe(true);
  expect(Object.keys(useGuestItemStore.getState().pendingItemByGuest)).toEqual([machine]);
  expect(runGuestLink({ guestId: 'tasks', action: 'open', identifier: 'HERE-1' }, 'link', (key) => key)).toBe(false);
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

test('a Lead uses the catalog and PNG proxy of its own machine', async () => {
  const iconPacks = (color: string) => [{
    id: 'icons', name: color, icons: { cat: `art/${color}.png` }, tint: true,
  }];
  const parseLocal = parseGuestCatalogJson(JSON.stringify({
    guests: [{ ...row('tasks', true), iconPacks: iconPacks('here') }],
  }));
  useGuestsStore.setState({ guests: parseLocal?.guests ?? [], failure: null });
  const machineEntry = { ...row('tasks', true), iconPacks: iconPacks('there') };
  served = [machineEntry];
  files.length = 0;
  const directory = `/nodes/${NODE}/home/shop/app`;
  const names = new Map<string, string[]>();
  const loads: Array<Promise<Response>> = [];
  function Lead({ directory }: { directory: string }) {
    const { packs } = useLeadIconPacks(directory);
    names.set(directory, packs.map(({ name }) => name));
    const asset = findLeadIcon(packs, 'tasks:icons:cat')?.asset;
    const source = asset?.kind === 'png' ? asset.src : null;
    React.useEffect(() => {
      if (source?.load && directory.startsWith('/nodes/')) loads.push(source.load());
    }, [directory, source]);
    return null;
  }
  await act(async () => markMachine('online'));
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<><Lead directory="/local" /><Lead directory={directory} /></>));
  expect(names.get('/local')).toEqual(['OpenChamber', 'here']);
  expect(names.get(directory)).toEqual(['OpenChamber', 'there']);
  expect(await (await loads[0]).text()).toBe('fixture image');
  expect(files).toContain(JSON.stringify({ path: 'art/there.png' }));
  expect(files).not.toContain(JSON.stringify({ path: 'art/here.png' }));

  const change = () => act(async () => EventSourceFixture.instances.at(-1)?.emit('openchamber:node-guests-changed', { nodeId: NODE }));
  status = 502;
  await change();
  expect(names.get(directory)).toEqual(['OpenChamber', 'there']);
  expect(names.get('/local')).toEqual(['OpenChamber', 'here']);
  status = 200;
  served = [];
  await change();
  expect(names.get(directory)).toEqual(['OpenChamber']);
  await act(async () => root.unmount());
});

const setLeadIcons = (keys: string[]) => {
  const catalog = parseGuestCatalogJson(JSON.stringify({ guests: [{
    ...row('tasks', true),
    iconPacks: [{ id: 'queue', name: 'Queue', icons: Object.fromEntries(keys.map((key) => [key, `art/${key}.png`])) }],
  }] }));
  useGuestsStore.setState({ status: 'ready', guests: catalog?.guests ?? [], failure: null });
};

const leadGlyph = (sessionId: string, icon: string) => (
  <LeadAvatarIcon key={sessionId} sessionId={sessionId} avatar={{ directory: '/local', at: 1, icon: `tasks:queue:${icon}`, color: '#0e8294' }} />
);

test('a saved icon the pack dropped uses the built-in mark until the pack offers it again', async () => {
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  await act(async () => {
    setLeadIcons(['keep']);
    root.render(leadGlyph('old', 'gone'));
  });
  const absent = element.querySelector('use')?.getAttribute('href');
  await act(async () => setLeadIcons(['keep', 'gone']));
  const present = !!element.querySelector('img[src^="blob:"]');
  await act(async () => root.unmount());
  expect(absent?.startsWith('#oc-lead-bot-')).toBe(true);
  expect(present).toBe(true);
});

test('a lead keeps its extension face through a failed catalog read and never shows a bot before the first one', async () => {
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  useGuestsStore.setState({ status: 'loading', guests: [], failure: null });
  await act(async () => root.render(leadGlyph('early', 'first')));
  expect(element.querySelector('use')).toBeNull();
  await act(async () => setLeadIcons(['first']));
  expect(element.querySelector('img[src^="blob:"]')).not.toBeNull();
  await act(async () => useGuestsStore.getState().markFailed(useGuestsStore.getState().runtimeKey, { method: 'GET', path: '/api/guests', kind: 'network' }));
  expect(element.querySelector('img[src^="blob:"]')).not.toBeNull();
  await act(async () => useGuestsStore.setState({ guests: [], failure: null }));
  expect(element.querySelector('use')?.getAttribute('href')?.startsWith('#oc-lead-bot-')).toBe(true);
  await act(async () => root.unmount());
});

test('the VS Code bootstrap uses the built-in avatar even with an installed pack in the catalog', async () => {
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  const reads = localPngReads.length;
  Object.defineProperty(window, '__VSCODE_CONFIG__', { configurable: true, value: { viewMode: 'sidebar' } });
  try {
    await act(async () => {
      setLeadIcons(['keep']);
      root.render(leadGlyph('vscode', 'keep'));
    });
    expect(element.querySelector('use')?.getAttribute('href')?.startsWith('#oc-lead-bot-')).toBe(true);
    expect(localPngReads.length).toBe(reads);
  } finally {
    await act(async () => root.unmount());
    Reflect.deleteProperty(window, '__VSCODE_CONFIG__');
  }
});

test('catalog changes reload a mounted Lead image only when its asset identity changes', async () => {
  localPngReads.length = 0;
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  const imageUrl = () => element.querySelector('img')?.getAttribute('src');
  const keep = '/api/guests/tasks/art/keep.png';
  const moved = '/api/guests/tasks/art/moved.png';
  try {
    await act(async () => {
      setLeadIcons(['keep']);
      root.render(leadGlyph('catalog', 'keep'));
    });
    const guest = useGuestsStore.getState().guests[0];
    const pack = guest?.iconPacks?.[0];
    if (!guest || !pack) throw new Error('Lead image fixture missing from catalog');
    const unrelated = { ...guest, id: 'unrelated', iconPacks: undefined, enabled: true };
    const first = imageUrl();
    expect(first?.startsWith('blob:')).toBe(true);
    expect(localPngReads).toEqual([keep]);
    expect(lastLocalPngVersion).toBe('.0');

    for (const enabled of [true, false]) {
      await act(async () => useGuestsStore.setState({ guests: [{ ...guest }, { ...unrelated, enabled }] }));
      expect(localPngReads).toEqual([keep]);
      expect(imageUrl()).toBe(first);
    }

    const updated = { ...guest, version: '2.0.0' };
    await act(async () => useGuestsStore.setState({ guests: [updated] }));
    const second = imageUrl();
    expect(second?.startsWith('blob:')).toBe(true);
    expect(second).not.toBe(first);
    expect(localPngReads).toEqual([keep, keep]);
    expect(lastLocalPngVersion).toBe('2.0.0.0');

    await act(async () => useGuestsStore.setState({
      guests: [{ ...updated, iconPacks: [{ ...pack, icons: { ...pack.icons, keep: 'art/moved.png' } }] }],
    }));
    const third = imageUrl();
    expect(third).not.toBe(second);
    expect(localPngReads).toEqual([keep, keep, moved]);
  } finally {
    await act(async () => root.unmount());
  }
});
