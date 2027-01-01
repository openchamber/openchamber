import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';
import { EMPTY_GUEST_MARK_INDEX, marksOfMachine, type GuestMarkEntry } from '@/lib/guests/marks';
import { useGuestMarksStore } from '@/lib/guests/marks-store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useGitStore } from '@/stores/useGitStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { replaceGlobalSessionStatusById } from '@/sync/global-session-status';
import { applySessionActivityTimingMutations, resetSessionActivityTiming } from '@/sync/session-activity-timing';
import { applyBackgroundShellEvents, resetBackgroundShells } from '@/sync/background-shells';
import { backgroundImageRevision, replaceImageJobs, resetBackgroundImages } from '@/sync/background-images';
import type { SessionNodeItemProps } from './SessionNodeItem';

const surfaces: Array<{ mode: string; directory: string | null }> = [];
const links: Array<{ url: string; directory: string | null }> = [];
const selected: Array<{ sessionId: string; directory: string | null }> = [];
let rowRenders = 0;
const syncContext = await import('@/sync/sync-context');
mock.module('@/sync/sync-context', () => ({
  ...syncContext,
  useSessionBlockingRequests: () => ({ hasPendingPermissions: false, hasPendingQuestions: false }),
}));
const aiRename = await import('@/sync/use-session-ai-rename');
mock.module('@/sync/use-session-ai-rename', () => ({
  ...aiRename,
  useIsSessionAiRenamePending: () => false,
}));
mock.module('@/components/sourceBoard/boardRepository', () => ({
  useLinkRepository: () => ({ status: 'ready', directory: '', owned: true, retry: () => undefined }),
}));
mock.module('./useSessionRefLines', () => ({
  useSessionRefLines: () => {
    rowRenders += 1;
    return { refLines: [], branchPrIconColor: null };
  },
}));
const sync = await import('@/sync/use-sync');
mock.module('@/sync/use-sync', () => ({
  ...sync,
  useSessionMessageRecordsForExport: () => async () => [],
  usePrefetchSessionMessages: () => () => undefined,
}));
const openSurface = await import('@/lib/guests/open-surface');
mock.module('@/lib/guests/open-surface', () => ({
  ...openSurface,
  openGuestSurface: ({ mode, directory }: { mode: string; directory: string | null }) => {
    surfaces.push({ mode, directory });
    return { ok: true };
  },
}));
const openUrl = await import('@/lib/guests/open-url');
mock.module('@/lib/guests/open-url', () => ({
  ...openUrl,
  openGuestUrl: async (url: string, directory: string | null) => {
    links.push({ url, directory });
    return true;
  },
}));
const { SessionNodeItem } = await import('./SessionNodeItem');

const guest = (id: string, name: string, entry?: string): InstalledGuest => ({
  id,
  name,
  icon: 'window',
  source: 'path',
  marks: true,
  ...(entry ? { entry } : {}),
  capabilities: { requested: ['service', 'marks'], granted: ['service', 'marks'] },
});

const mark = (guestId: string, target: GuestMarkEntry['target'], text: string, url?: string): GuestMarkEntry => ({
  guestId,
  target,
  mark: { icon: 'check', tone: 'success', text, ...(url ? { url } : {}) },
});

type DirectoryGitState = NonNullable<ReturnType<ReturnType<typeof useGitStore.getState>['getDirectoryState']>>;
const onBranch = (current: string): DirectoryGitState => ({
  isGitRepo: true,
  repoUnreadable: null,
  status: { current, tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: 0,
  lastStatusFetch: 0,
  lastStatusChange: 0,
  lastLogFetch: 0,
  lastBranchesFetch: 0,
  lastIdentityFetch: 0,
  logMaxCount: 25,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: false,
  isLoadingLog: false,
  isLoadingBranches: false,
  isLoadingIdentity: false,
});

const noop = () => undefined;
const rowProps = (overrides: Partial<SessionNodeItemProps> = {}, directory = '/project-a'): SessionNodeItemProps => ({
  node: {
    session: {
      id: 'ses_row', projectID: 'project-a', title: 'Add the login form',
      directory, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    },
    children: [], worktree: null,
  },
  ownsWork: false, projectId: 'project-a', renderContext: 'project',
  folderOwnerKey: 'project-a', groupDirectory: '/project-a',
  pinnedSessionIds: new Set(), expandedParents: new Set(),
  editingId: null, editingRowKey: null, editTitle: '', openSidebarMenuKey: null,
  setEditingId: noop, setEditingRowKey: noop, setEditTitle: noop,
  handleSaveEdit: noop, handleCancelEdit: noop, toggleParent: noop,
  handleSessionSelect: (sessionId, sessionDirectory) => { selected.push({ sessionId, directory: sessionDirectory }); },
  handleSessionDoubleClick: noop,
  setOpenSidebarMenuKey: noop, createFolderAndStartRename: () => null,
  handleDeleteSession: noop, handleRestoreSession: noop,
  startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
  mobileVariant: false, alwaysShowActions: false,
  subtreeContainsEditing: new Set(), menuOpenSessionId: null, nodeStructureKey: '',
  ...overrides,
});

let win: Window;
let root: Root;
let host: HTMLElement;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const originalProjects = useProjectsStore.getState();
const originalGit = useGitStore.getState();
const originalSessions = useGlobalSessionsStore.getState();

const showMarks = (guests: InstalledGuest[], entries: GuestMarkEntry[]): void => {
  useGuestMarksStore.getState().setGuests(guests);
  useGuestMarksStore.getState().replaceEntries(entries, 'server-a');
};
const render = async (props: SessionNodeItemProps): Promise<void> => {
  await act(async () => root.render(<I18nProvider><SessionNodeItem {...props} /></I18nProvider>));
};
const drawn = (): string[] => Array.from(host.querySelectorAll('[data-guest-mark]')).map((node) => node.getAttribute('aria-label') ?? '');

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement,
    HTMLIFrameElement: win.HTMLIFrameElement, Event: win.Event, MouseEvent: win.MouseEvent,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    ResizeObserver: win.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  useProjectsStore.setState({ projects: [{ id: 'project-a', path: '/project-a' }] });
  useGuestMarksStore.setState({ ...EMPTY_GUEST_MARK_INDEX, runtimeKey: 'server-a', entries: [], guests: [], places: [{ path: '/project-a', projectId: 'project-a' }] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useProjectsStore.setState(originalProjects, true);
  useGitStore.setState(originalGit, true);
  useGlobalSessionsStore.setState(originalSessions, true);
  replaceGlobalSessionStatusById(new Map());
  resetSessionActivityTiming();
  resetBackgroundShells();
  resetBackgroundImages();
  surfaces.length = 0;
  links.length = 0;
  selected.length = 0;
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('a row shows the running mark while its linked /btw session works', async () => {
  const props = rowProps();
  const session = {
    ...props.node.session,
    metadata: { openchamber: { btwSessionID: 'ses_btw' } },
  };
  const linkedProps: SessionNodeItemProps = { ...props, node: { ...props.node, session } };
  replaceGlobalSessionStatusById(new Map([['ses_btw', { status: { type: 'busy' }, directory: '/project-a' }]]));
  await render(linkedProps);
  expect(host.querySelector('[data-session-activity-indicator="running"]')).not.toBeNull();

  await act(async () => replaceGlobalSessionStatusById(new Map()));
  expect(host.querySelector('[data-session-activity-indicator="running"]')).toBeNull();
});

test('a row takes its running duration from a linked /btw session waiting on a background command', async () => {
  const props = rowProps();
  const session = {
    ...props.node.session,
    metadata: { openchamber: { btwSessionID: 'ses_btw' } },
  };
  applySessionActivityTimingMutations([{
    type: 'observe',
    sessionId: 'ses_btw',
    phase: 'active',
    turnStart: { at: Date.now() - 5000, source: 'host' },
  }]);
  applyBackgroundShellEvents('/project-a', [{
    type: 'shell.started',
    properties: {
      shell: {
        id: 'sh_btw',
        sessionID: 'ses_btw',
        command: 'sleep 300',
        file: '/tmp/sh_btw.out',
        startedAt: 1,
      },
    },
  }]);
  await render({ ...props, node: { ...props.node, session } });
  expect(host.querySelector('[data-session-activity-indicator="shell"]')).not.toBeNull();
  expect(host.querySelector('[aria-label^="Active for"]')).not.toBeNull();
});

test('the media mark and duration follow the owner before its linked /btw session', async () => {
  const props = rowProps();
  const session = { ...props.node.session, metadata: { openchamber: { btwSessionID: 'ses_btw' } } };
  const startedAt = Date.now() - 5000;
  const video = { kind: 'video' as const, id: 'video_1', path: 'clip.mp4', sessionID: 'ses_btw', startedAt };
  const image = { kind: 'image' as const, id: 'image_1', path: 'frame.png', sessionID: session.id, startedAt };
  applySessionActivityTimingMutations([{
    type: 'observe', sessionId: video.sessionID, phase: 'active', turnStart: { at: startedAt, source: 'host' },
  }]);
  replaceImageJobs([image, video], backgroundImageRevision());
  await render({ ...props, node: { ...props.node, session } });
  expect(host.querySelector('[data-session-activity-indicator="image"]')).not.toBeNull();
  expect(host.querySelector('[aria-label^="Active for"]')).toBeNull();

  await act(async () => replaceImageJobs([video], backgroundImageRevision()));
  expect(host.querySelector('[data-session-activity-indicator="video"]')).not.toBeNull();
  expect(host.querySelector('[aria-label^="Active for"]')).not.toBeNull();

  await act(async () => replaceImageJobs([], backgroundImageRevision()));
  expect(host.querySelector('[data-session-activity-indicator="video"]')).toBeNull();
  expect(host.querySelector('[aria-label^="Active for"]')).toBeNull();
});

test('a row draws two marks in catalog order, each named by its extension', async () => {
  showMarks(
    [guest('ci', 'CI Watch', 'panel/index.html'), guest('deploy', 'Deploy Log'), guest('review', 'Review Bot')],
    [mark('review', { sessionId: 'ses_row' }, 'Approved'), mark('deploy', { sessionId: 'ses_row' }, 'Deployed'), mark('ci', { sessionId: 'ses_row' }, 'Checks passed')],
  );
  await render(rowProps());
  expect(drawn()).toEqual(['CI Watch: Checks passed', 'Deploy Log: Deployed']);
  expect(host.textContent).not.toContain('+1');
});

test('a mark set while the row is shown appears, and one set on another row leaves this row alone', async () => {
  const guests = [guest('ci', 'CI Watch', 'panel/index.html')];
  showMarks(guests, []);
  await render(rowProps());
  expect(drawn()).toEqual([]);

  let renders = rowRenders;
  await act(async () => showMarks(guests, [mark('ci', { sessionId: 'ses_other' }, 'Checks failed')]));
  expect(rowRenders).toBe(renders);
  expect(drawn()).toEqual([]);

  await act(async () => showMarks(guests, [mark('ci', { sessionId: 'ses_other' }, 'Checks failed'), mark('ci', { sessionId: 'ses_row' }, 'Checks passed')]));
  expect(rowRenders).toBeGreaterThan(renders);
  expect(drawn()).toEqual(['CI Watch: Checks passed']);

  renders = rowRenders;
  await act(async () => showMarks(guests, [mark('ci', { sessionId: 'ses_other' }, 'Checks passed'), mark('ci', { sessionId: 'ses_row' }, 'Checks passed')]));
  expect(rowRenders).toBe(renders);

  await act(async () => showMarks(guests, [mark('ci', { sessionId: 'ses_other' }, 'Checks passed')]));
  expect(drawn()).toEqual([]);
});

test('the session mark wins over the branch mark, and the branch mark over the folder mark', async () => {
  useGitStore.setState({ directories: new Map([['/project-a', onBranch('main')]]) });
  const guests = [guest('ci', 'CI Watch', 'panel/index.html')];
  showMarks(guests, [mark('ci', { directory: '/project-a' }, 'Folder')]);
  await render(rowProps());
  expect(drawn()).toEqual(['CI Watch: Folder']);
  await act(async () => showMarks(guests, [mark('ci', { directory: '/project-a' }, 'Folder'), mark('ci', { directory: '/project-a', branch: 'main' }, 'Branch')]));
  expect(drawn()).toEqual(['CI Watch: Branch']);
  await act(async () => showMarks(guests, [mark('ci', { sessionId: 'ses_row' }, 'Session'), mark('ci', { directory: '/project-a' }, 'Folder'), mark('ci', { directory: '/project-a', branch: 'main' }, 'Branch')]));
  expect(drawn()).toEqual(['CI Watch: Session']);
  await act(async () => showMarks(guests, [mark('ci', { directory: '/project-a', branch: 'other' }, 'Another branch')]));
  expect(drawn()).toEqual([]);
});

test('a click on a mark of an extension with a panel selects the session and opens the panel there, once', async () => {
  showMarks([guest('ci', 'CI Watch', 'panel/index.html')], [mark('ci', { sessionId: 'ses_row' }, 'Checks passed', 'https://ci.test/ignored')]);
  await render(rowProps());
  const button = host.querySelector<HTMLButtonElement>('button[data-guest-mark="ci"]');
  expect(button).not.toBeNull();
  await act(async () => button?.click());
  expect(selected).toEqual([{ sessionId: 'ses_row', directory: '/project-a' }]);
  expect(surfaces).toEqual([{ mode: 'plugin:ci', directory: '/project-a' }]);
  expect(links).toEqual([]);
});

test('a click on a mark of an extension without a panel opens its link and selects nothing', async () => {
  showMarks([guest('deploy', 'Deploy Log')], [mark('deploy', { sessionId: 'ses_row' }, 'Deployed', 'https://deploy.test/runs/7')]);
  await render(rowProps());
  await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark="deploy"]')?.click());
  expect(links.map((link) => link.url)).toEqual(['https://deploy.test/runs/7']);
  expect(selected).toEqual([]);
  expect(surfaces).toEqual([]);
});

test('a mark with nothing to open is an image, not a button', async () => {
  showMarks([guest('deploy', 'Deploy Log')], [mark('deploy', { sessionId: 'ses_row' }, 'Deployed')]);
  await render(rowProps());
  const node = host.querySelector('[data-guest-mark="deploy"]');
  expect(node?.tagName).toBe('SPAN');
  expect(node?.getAttribute('role')).toBe('img');
  expect(node?.getAttribute('aria-label')).toBe('Deploy Log: Deployed');
});

test('a row of an isolated space shows no marks', async () => {
  const directory = '/spaces/0123456789ab/app';
  showMarks([guest('ci', 'CI Watch', 'panel/index.html')], [mark('ci', { sessionId: 'ses_row' }, 'Checks passed'), mark('ci', { directory }, 'Folder')]);
  await render(rowProps({}, directory));
  expect(drawn()).toEqual([]);
});

test('a mark this computer\'s extension sets on a machine\'s session shows on that row', async () => {
  showMarks([guest('deploy', 'Deploy Log')], [mark('deploy', { sessionId: 'ses_row' }, 'Deployed', 'https://deploy.test/runs/7')]);
  await render(rowProps({}, '/nodes/f0f00f5875a1/project-a'));
  expect(drawn()).toEqual(['Deploy Log: Deployed']);
  await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark="deploy"]')?.click());
  expect(links.map((link) => link.url)).toEqual(['https://deploy.test/runs/7']);
});

const MACHINE = 'f0f00f5875a1';
const OTHER_MACHINE = 'a1a1a1a1a1a1';
const machineGuest = (nodeId: string, id: string, name: string, entry?: string): InstalledGuest => ({ ...guest(id, name, entry), id: `node:${nodeId}:${id}` });

test('a mark of this computer on a machine\'s row opens its link even when its extension has a panel, and is an image without one', async () => {
  const guests = [guest('ci', 'CI Watch', 'panel/index.html')];
  showMarks(guests, [mark('ci', { sessionId: 'ses_row' }, 'Checks passed', 'https://ci.test/runs/7')]);
  await render(rowProps({}, `/nodes/${MACHINE}/project-a`));
  await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark="ci"]')?.click());
  expect(links.map((link) => link.url)).toEqual(['https://ci.test/runs/7']);
  expect(surfaces).toEqual([]);
  await act(async () => showMarks(guests, [mark('ci', { sessionId: 'ses_row' }, 'Checks passed')]));
  expect(host.querySelector('[data-guest-mark="ci"]')?.tagName).toBe('SPAN');
});

test('a folder or branch mark of this computer never reaches a machine\'s row through an equal path or branch', async () => {
  const directory = `/nodes/${MACHINE}/project-a`;
  useGitStore.setState({ directories: new Map([['/project-a', onBranch('main')], [directory, onBranch('main')]]) });
  useGuestMarksStore.getState().setPlaces([{ path: '/project-a', projectId: 'project-a' }, { path: directory, projectId: directory }]);
  showMarks([guest('ci', 'CI Watch')], [
    mark('ci', { directory: '/project-a' }, 'Folder'),
    mark('ci', { directory: '/project-a', branch: 'main' }, 'Branch'),
    mark('ci', { directory }, 'Machine folder'),
    mark('ci', { directory, branch: 'main' }, 'Machine branch'),
  ]);
  await render(rowProps({}, directory));
  expect(drawn()).toEqual([]);
});

test('a machine\'s marks show on its own rows by session, branch and folder, and on no other computer\'s', async () => {
  const directory = `/nodes/${MACHINE}/project-a`;
  const other = `/nodes/${OTHER_MACHINE}/project-a`;
  useGitStore.setState({ directories: new Map([['/project-a', onBranch('main')], [directory, onBranch('main')], [other, onBranch('main')]]) });
  useGuestMarksStore.getState().setPlaces(['/project-a', directory, other].map((path) => ({ path, projectId: path === '/project-a' ? 'project-a' : path })));
  const guests = [machineGuest(MACHINE, 'ci', 'CI Watch · studio'), machineGuest(OTHER_MACHINE, 'ci', 'CI Watch · attic')];
  for (const target of [{ sessionId: 'ses_row' }, { directory: '/project-a' }, { directory: '/project-a', branch: 'main' }]) {
    showMarks(guests, []);
    useGuestMarksStore.getState().replaceEntries(marksOfMachine(MACHINE, [mark('ci', target, 'Checks passed')]), 'server-a', MACHINE);
    await render(rowProps({}, directory));
    expect(drawn()).toEqual(['CI Watch · studio: Checks passed']);
    await render(rowProps({}, other));
    expect(drawn()).toEqual([]);
    await render(rowProps());
    expect(drawn()).toEqual([]);
  }
});

test('a machine\'s mark opens that machine\'s panel on the row\'s session', async () => {
  const directory = `/nodes/${MACHINE}/project-a`;
  useGuestMarksStore.getState().setGuests([machineGuest(MACHINE, 'ci', 'CI Watch · studio', 'panel/index.html')]);
  useGuestMarksStore.getState().replaceEntries(marksOfMachine(MACHINE, [mark('ci', { sessionId: 'ses_row' }, 'Checks passed')]), 'server-a', MACHINE);
  await render(rowProps({}, directory));
  await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark]')?.click());
  expect(selected).toEqual([{ sessionId: 'ses_row', directory }]);
  expect(surfaces).toEqual([{ mode: `plugin:node:${MACHINE}:ci`, directory }]);
});

test('a machine\'s public link opens beside the folder on screen, and its loopback link opens the row\'s session first', async () => {
  const directory = `/nodes/${MACHINE}/project-a`;
  const steps: string[] = [];
  const originalUI = useUIStore.getState();
  const originalDirectory = useDirectoryStore.getState();
  useDirectoryStore.setState({ currentDirectory: '/on-screen' });
  useUIStore.setState({ openContextPreview: (folder, url) => { steps.push(`${folder} ${url}`); } });
  useGuestMarksStore.getState().setGuests([machineGuest(MACHINE, 'deploy', 'Deploy Log · studio')]);
  const click = async (url: string) => {
    useGuestMarksStore.getState().replaceEntries(marksOfMachine(MACHINE, [mark('deploy', { sessionId: 'ses_row' }, 'Deployed', url)]), 'server-a', MACHINE);
    await render(rowProps({ handleSessionSelect: (id, folder) => { steps.push(`select ${id} ${folder}`); } }, directory));
    await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark]')?.click());
  };
  try {
    await click('https://deploy.example.com/runs/7');
    expect(links).toEqual([{ url: 'https://deploy.example.com/runs/7', directory: '/on-screen' }]);
    expect(steps).toEqual([]);
    await click('https://localhost:3000/');
    expect(steps).toEqual([`select ses_row ${directory}`, `${directory} https://localhost:3000/`]);
  } finally {
    useUIStore.setState(originalUI, true);
    useDirectoryStore.setState(originalDirectory, true);
  }
});

test('a machine whose extensions change or that goes out of reach renders no row of another computer', async () => {
  const other = `/nodes/${OTHER_MACHINE}/project-a`;
  const here = guest('ci', 'CI Watch');
  const there = () => machineGuest(OTHER_MACHINE, 'ci', 'CI Watch · attic');
  const studio = (name: string) => machineGuest(MACHINE, 'ci', name);
  const { setGuests, replaceEntries } = useGuestMarksStore.getState();
  for (const directory of ['/project-a', other]) {
    setGuests([here, studio('CI Watch · studio'), there()]);
    replaceEntries([mark('ci', { directory: '/project-a' }, 'Here')], 'server-a');
    replaceEntries(marksOfMachine(OTHER_MACHINE, [mark('ci', { sessionId: 'ses_row' }, 'There')]), 'server-a', OTHER_MACHINE);
    await render(rowProps({}, directory));
    expect(drawn()).toHaveLength(1);
    const renders = rowRenders;
    await act(async () => setGuests([here, studio('CI Watch · renamed'), { ...studio('Extra'), id: `node:${MACHINE}:extra` }, there()]));
    await act(async () => setGuests([here, there()]));
    expect([directory, rowRenders - renders]).toEqual([directory, 0]);
    expect(drawn()).toHaveLength(1);
  }
});

test('a row draws the record the session store holds now, not the one its structure was built from', async () => {
  const props = rowProps();
  const live = { ...props.node.session, title: 'Add the signup form', time: { created: 1, updated: 5, idle: 5 } };
  useGlobalSessionsStore.setState({ entityById: new Map([[live.id, live]]) });
  await render(props);
  expect(host.textContent).toContain('Add the signup form');
  expect(host.textContent).not.toContain('Add the login form');

  await act(async () => useGlobalSessionsStore.setState({ entityById: new Map([[live.id, { ...live, title: 'Add the reset form' }]]) }));
  expect(host.textContent).toContain('Add the reset form');
});

test('a one-line row in a zone of a session on another machine carries the machine mark, named, where a lead icon sits', async () => {
  await render(rowProps({
    renderContext: 'mixed-compact',
    secondaryMeta: { projectLabel: 'mh-proj', machineName: 'island-sideboard', place: 'machine' },
  }, '/nodes/f0f00f5875a1/home/exedev/mh-proj'));
  const mark = host.querySelector('[aria-label="Machine: island-sideboard"]');
  expect(mark).not.toBeNull();
  expect(host.textContent?.indexOf('Add the login form')).toBeGreaterThan(-1);
  expect(mark?.compareDocumentPosition(host.querySelector('.oc-title-rest') ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('a detailed row of a session on another machine reads like the local row: machine mark, project, then the branch the machine reports', async () => {
  const directory = '/nodes/f0f00f5875a1/home/exedev/mh-proj';
  useGitStore.setState({ directories: new Map([[directory, onBranch('feature/login')]]) });
  await render(rowProps({
    renderContext: 'timeline-mixed',
    detailed: true,
    secondaryMeta: { projectLabel: 'mh-proj', machineName: 'island-sideboard', place: 'machine' },
  }, directory));
  expect(host.textContent).toContain('feature/login');
  expect(host.textContent).not.toContain('island-sideboard');
  const mark = host.querySelector('[aria-label="Machine: island-sideboard"]');
  expect(mark).not.toBeNull();
  const branch = Array.from(host.querySelectorAll('span')).find((node) => node.textContent === 'feature/login');
  expect(mark?.compareDocumentPosition(branch ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('a detailed row names a project that only another machine has', async () => {
  const directory = '/nodes/f0f00f5875a1/home/exedev/mh-proj';
  useProjectsStore.setState({ projects: [{ id: 'project-a', path: '/project-a' }, { id: 'project-b', path: '/project-b' }] });
  useGitStore.setState({ directories: new Map([[directory, onBranch('main')]]) });
  await render(rowProps({
    renderContext: 'timeline-mixed',
    detailed: true,
    projectId: 'machine-project',
    secondaryMeta: { projectLabel: 'mh-proj', machineName: 'island-sideboard', place: 'machine' },
  }, directory));
  expect(host.textContent).toContain('mh-proj·main');
  const mark = host.querySelector('[aria-label="Machine: island-sideboard"]');
  const name = Array.from(host.querySelectorAll('span')).find((node) => node.textContent === 'mh-proj');
  expect(mark?.compareDocumentPosition(name ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('a parent lead row of a session on another machine reads lead, machine, title, as a work row does, with the chevron over the lead', async () => {
  const props = rowProps({ secondaryMeta: { machineName: 'island-sideboard', place: 'machine' } }, '/nodes/f0f00f5875a1/home/exedev/mh-proj');
  const session = { ...props.node.session, metadata: { openchamber: { lead: { at: 1 } } } };
  const child = { ...props.node.session, id: 'ses_child', parentID: 'ses_row', title: 'Review' };
  await render({ ...props, node: { ...props.node, session, children: [{ session: child, children: [], worktree: null }] } });
  const chevron = host.querySelector('[aria-expanded]');
  const mark = host.querySelector('[aria-label="Machine: island-sideboard"]');
  const lead = host.querySelector('[aria-label="Lead"]');
  const title = host.querySelector('.oc-title-rest');
  expect(chevron).not.toBeNull();
  expect(mark).not.toBeNull();
  expect(lead).not.toBeNull();
  expect(host.textContent).not.toContain('island-sideboard');
  // The chevron shares the slot with the first mark instead of standing in front of it.
  expect(chevron?.parentElement?.parentElement?.contains(lead ?? null)).toBe(true);
  expect(lead?.compareDocumentPosition(mark ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(mark?.compareDocumentPosition(title ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  // Inside the row's main button the whole-row tooltip and the hover actions cover the mark.
  expect(mark?.closest('[data-session-row-main]')).toBeNull();
});

