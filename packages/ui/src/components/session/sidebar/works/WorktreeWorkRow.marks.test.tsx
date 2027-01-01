import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';
import { EMPTY_GUEST_MARK_INDEX, marksOfMachine, type GuestMarkEntry } from '@/lib/guests/marks';
import { useGuestMarksStore } from '@/lib/guests/marks-store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useGitStore } from '@/stores/useGitStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { applyGlobalSessionStatusEvent, replaceGlobalSessionStatusById } from '@/sync/global-session-status';
import { resetSessionActivityTiming } from '@/sync/session-activity-timing';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { worktreeForSection } from '../sessionRowFolders';
import type { SessionGroup } from '../types';

const surfaces: Array<{ mode: string; directory: string | null }> = [];
const links: string[] = [];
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
  openGuestUrl: async (url: string) => {
    links.push(url);
    return true;
  },
}));
const { WorktreeWorkRow } = await import('./WorktreeWorkRow');

const WORKTREE = '/trees/app/feature-login';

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

const group = (sessions: SessionGroup['sessions'] = []): SessionGroup => ({
  id: 'worktree:feature-login',
  label: 'feature-login',
  branch: 'feature-login',
  description: null,
  isMain: false,
  worktree: { path: WORKTREE, projectDirectory: '/project-a', branch: 'feature-login', label: 'feature-login' },
  directory: WORKTREE,
  sessions,
});

const noop = () => undefined;
const row = (detailed: boolean, sessions?: SessionGroup['sessions']) => (
  <I18nProvider>
    <WorktreeWorkRow
      group={group(sessions)}
      groupKey="project-a:worktree:feature-login"
      projectId="project-a"
      depth={0}
      detailed={detailed}
      mixed={false}
      inPinnedZone={false}
      collapsed
      empty={!sessions?.length}
      alwaysShowActions={false}
      mobileVariant={false}
      onToggle={noop}
      setSessionSwitcherOpen={noop}
    />
  </I18nProvider>
);

let win: Window;
let root: Root;
let host: HTMLElement;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const originalProjects = useProjectsStore.getState();
const originalSessionUI = useSessionUIStore.getState();

const showMarks = (guests: InstalledGuest[], entries: GuestMarkEntry[]): void => {
  useGuestMarksStore.getState().setGuests(guests);
  useGuestMarksStore.getState().replaceEntries(entries, 'server-a');
};
const drawn = (): string[] => Array.from(host.querySelectorAll('[data-guest-mark]')).map((node) => node.getAttribute('aria-label') ?? '');

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement,
    HTMLIFrameElement: win.HTMLIFrameElement, Event: win.Event, CustomEvent: win.CustomEvent, MouseEvent: win.MouseEvent,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    ResizeObserver: win.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  useProjectsStore.setState({ projects: [{ id: 'project-a', path: '/project-a' }], activeProjectId: 'project-a' });
  useGuestMarksStore.setState({
    ...EMPTY_GUEST_MARK_INDEX,
    runtimeKey: 'server-a',
    entries: [],
    guests: [],
    places: [{ path: '/project-a', projectId: 'project-a' }, { path: WORKTREE, projectId: 'project-a' }],
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useProjectsStore.setState(originalProjects, true);
  useSessionUIStore.setState(originalSessionUI, true);
  replaceGlobalSessionStatusById(new Map());
  resetSessionActivityTiming();
  surfaces.length = 0;
  links.length = 0;
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

for (const detailed of [false, true]) {
  test(`a worktree's row shows the marks on its branch and on its folder (detailed: ${detailed})`, async () => {
    showMarks(
      [guest('ci', 'CI Watch', 'panel/index.html'), guest('deploy', 'Deploy Log')],
      [
        // Named through the project root: the branch belongs to the repository, not to one folder.
        mark('ci', { directory: '/project-a', branch: 'feature-login' }, '2 checks failed'),
        mark('deploy', { directory: WORKTREE }, 'Preview is up', 'https://deploy.test/preview'),
        mark('deploy', { directory: '/project-a', branch: 'main' }, 'On another branch'),
        mark('ci', { sessionId: 'ses_elsewhere' }, 'On a session'),
      ],
    );
    await act(async () => root.render(row(detailed)));
    expect(drawn()).toEqual(['CI Watch: 2 checks failed', 'Deploy Log: Preview is up']);
  });
}

test('a click on a mark opens the work and the extension panel in its folder, and a link mark opens only its link', async () => {
  showMarks(
    [guest('ci', 'CI Watch', 'panel/index.html'), guest('deploy', 'Deploy Log')],
    [
      mark('ci', { directory: '/project-a', branch: 'feature-login' }, '2 checks failed'),
      mark('deploy', { directory: WORKTREE }, 'Preview is up', 'https://deploy.test/preview'),
    ],
  );
  await act(async () => root.render(row(false)));

  await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark="deploy"]')?.click());
  expect(links).toEqual(['https://deploy.test/preview']);
  expect(surfaces).toEqual([]);
  expect(useSessionUIStore.getState().newSessionDraft.open).toBe(originalSessionUI.newSessionDraft.open);

  await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark="ci"]')?.click());
  expect(surfaces).toEqual([{ mode: 'plugin:ci', directory: WORKTREE }]);
  // A work without sessions opens as a new chat in its folder.
  expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe(WORKTREE);
});

test('a mark of an extension limited to folders shows only while the row or its project lies inside them', async () => {
  const limited = (folders: string[]): InstalledGuest => ({ ...guest('deploy', 'Deploy Log'), folders });
  const entries = [mark('deploy', { directory: WORKTREE }, 'Preview is up')];
  showMarks([limited(['/project-a'])], entries);
  await act(async () => root.render(row(false)));
  expect(drawn()).toEqual(['Deploy Log: Preview is up']);

  await act(async () => showMarks([limited(['/elsewhere'])], entries));
  expect(drawn()).toEqual([]);
});

test('a one-line work row with a lead reads lead, worktree, title, and keeps its worktree mark when actions always show', async () => {
  const leadSession: SessionGroup['sessions'][number] = {
    session: {
      id: 'ses_lead', projectID: 'project-a', title: 'Run the login work', directory: WORKTREE, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 }, metadata: { openchamber: { lead: { at: 1 } } },
    },
    children: [],
    worktree: null,
  };
  for (const alwaysShowActions of [false, true]) {
    await act(async () => root.render(
      <I18nProvider>
        <WorktreeWorkRow
          group={group([leadSession])} groupKey="project-a:worktree:feature-login" projectId="project-a" depth={0} detailed={false} mixed={false}
          inPinnedZone={false} collapsed empty={false} alwaysShowActions={alwaysShowActions} mobileVariant={false} onToggle={noop} setSessionSwitcherOpen={noop}
        />
      </I18nProvider>,
    ));
    const worktreeMark = host.querySelector('[aria-label="Worktree"]');
    const lead = host.querySelector('[aria-label="Lead"]');
    const title = host.querySelector('.oc-title-rest');
    expect(worktreeMark).not.toBeNull();
    expect(host.querySelector('[aria-expanded]')).not.toBeNull();
    expect(lead?.compareDocumentPosition(worktreeMark ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(worktreeMark?.compareDocumentPosition(title ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }
});

test('a folded group moved to In work opens its unfinished session, not the finished lead it still lists', async () => {
  const task = (id: string, metadata: SessionGroup['sessions'][number]['session']['metadata']): SessionGroup['sessions'][number] => ({
    session: {
      id, projectID: 'project-a', title: id, directory: WORKTREE, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 }, metadata,
    },
    children: [],
    worktree: null,
  });
  const moved = worktreeForSection(group([
    task('ses_done_lead', { openchamber: { lead: { at: 1 }, work: { state: 'done' } } }),
    task('ses_open', { openchamber: { work: { state: 'open' } } }),
  ]), 'activity:work', new Map(), true);
  const opened: Array<string | null> = [];
  useSessionUIStore.setState({ setCurrentSession: (id) => { opened.push(id); } });
  await act(async () => root.render(
    <I18nProvider>
      <WorktreeWorkRow
        group={moved} groupKey="project-a:worktree:feature-login" projectId="project-a" depth={0} detailed={false} mixed
        inPinnedZone={false} collapsed empty={false} alwaysShowActions={false} mobileVariant={false} onToggle={noop} setSessionSwitcherOpen={noop}
      />
    </I18nProvider>,
  ));
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label^="Open "]')?.click());
  expect(opened).toEqual(['ses_open']);
});

test('a machine worktree is named like a local one, with the machine only as a mark and in its tooltip', async () => {
  const sessionNode = (id: string, directory: string): SessionGroup['sessions'][number] => ({
    // SAFETY: the row reads only ids, folders, times and metadata of its sessions.
    session: { id, title: `Fix login ${id}`, directory, time: { created: 1, updated: 1 } } as SessionGroup['sessions'][number]['session'],
    children: [],
    worktree: null,
  });
  const openLabel = () => host.querySelector('[aria-label^="Open "]')?.getAttribute('aria-label');
  const directory = '/nodes/f0f00f5875a1/home/me/app-fix';
  const workButtons = () => Array.from(host.querySelectorAll('button')).flatMap((button) => {
    const label = button.getAttribute('aria-label') ?? '';
    return label === 'Track as in work' || label === 'Mark done' ? [label] : [];
  });
  const machineRow = (detailed: boolean) => (
    <I18nProvider>
      <WorktreeWorkRow
        group={{
          id: `node:${directory}`, label: 'app-fix', branch: null, description: null, isMain: false, worktree: null, directory,
          machine: { nodeId: 'f0f00f5875a1', name: 'island', directory },
          sessions: [sessionNode('m1', directory), sessionNode('m2', directory)],
        }}
        groupKey={`project-a:node:${directory}`} projectId="project-a" depth={0} detailed={detailed} mixed={false} inPinnedZone={false}
        collapsed={false} empty={false} alwaysShowActions={false} mobileVariant={false} onToggle={noop} setSessionSwitcherOpen={noop}
      />
    </I18nProvider>
  );
  const originalGit = useGitStore.getState();
  const originalNameByBranch = useSessionDisplayStore.getState().worktreeNameByBranch;
  try {
    useGitStore.setState({ directories: new Map(originalGit.directories).set(directory, {
      isGitRepo: true, repoUnreadable: null, linesOwed: false,
      status: { current: 'fix/login', tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
      branches: null, log: null, identity: null, diffCache: new Map(), indexRevision: 0,
      lastRepoCheckAt: 0, lastStatusFetch: 0, lastStatusChange: 0, lastLogFetch: 0, lastBranchesFetch: 0, lastIdentityFetch: 0,
      logMaxCount: 25, askedRemoteOnlyBranches: [],
      isLoadingStatus: false, isLoadingLog: false, isLoadingBranches: false, isLoadingIdentity: false,
    }) });
    // Its session's title stands in for the task name a local worktree has; the branch is the machine's own Git answer.
    for (const [nameByBranch, name, line] of [[false, 'Fix login m1', 'fix/login'], [true, 'fix/login', 'Fix login m1']] as const) {
      useSessionDisplayStore.setState({ worktreeNameByBranch: nameByBranch });
      await act(async () => root.render(machineRow(false)));
      expect(workButtons()).toEqual(['Track as in work']);
      expect(openLabel()).toBe(`Open ${name}`);
      expect(host.querySelector('[aria-label="Worktree"]')).not.toBeNull();
      expect(host.textContent).not.toContain('app-fix');
      expect(host.textContent).not.toContain('island');
      expect(host.querySelector('[aria-label="Machine: island"]')).not.toBeNull();

      await act(async () => root.render(machineRow(true)));
      expect(host.textContent).toContain(line);
      expect(host.textContent).not.toContain('island');
      expect(host.querySelector('[aria-label="Machine: island"]')).not.toBeNull();
    }
  } finally {
    useGitStore.setState(originalGit, true);
    useSessionDisplayStore.setState({ worktreeNameByBranch: originalNameByBranch });
  }
});

test("a machine worktree shows that machine's folder and branch marks and none of this computer's", async () => {
  const directory = '/nodes/f0f00f5875a1/project-a';
  const targets = [{ directory: '/project-a' }, { directory: '/project-a', branch: 'main' }];
  useGuestMarksStore.getState().setPlaces([{ path: '/project-a', projectId: 'project-a' }, { path: directory, projectId: directory }]);
  const machineRow = (
    <I18nProvider>
      <WorktreeWorkRow
        group={{
          id: `node:${directory}`, label: 'project-a', branch: 'main', description: null, isMain: false, worktree: null, directory,
          machine: { nodeId: 'f0f00f5875a1', name: 'island', directory },
          sessions: [{
            session: {
              id: 'ses_there', projectID: 'project-a', title: 'Fix login', directory, cost: 0,
              tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
            },
            children: [], worktree: null,
          }],
        }}
        groupKey={`project-a:node:${directory}`} projectId="project-a" depth={0} detailed={false} mixed={false} inPinnedZone={false}
        collapsed empty={false} alwaysShowActions={false} mobileVariant={false} onToggle={noop} setSessionSwitcherOpen={noop}
      />
    </I18nProvider>
  );
  const originalGit = useGitStore.getState();
  const originalUI = useUIStore.getState();
  try {
    showMarks([guest('ci', 'CI Watch'), { ...guest('ci', 'CI Watch · island'), id: 'node:f0f00f5875a1:ci' }], targets.map((target) => mark('ci', target, 'Here')));
    await act(async () => root.render(machineRow));
    expect(drawn()).toEqual([]);
    for (const target of targets) {
      await act(async () => useGuestMarksStore.getState().replaceEntries(marksOfMachine('f0f00f5875a1', [mark('ci', target, 'There')]), 'server-a', 'f0f00f5875a1'));
      const shownFor = 'branch' in target ? 'branch' : 'folder';
      expect([shownFor, drawn()]).toEqual([shownFor, ['CI Watch · island: There']]);
    }

    const steps: string[] = [];
    useSessionUIStore.setState({ setCurrentSession: (id, folder) => { steps.push(`select ${id} ${folder}`); } });
    useUIStore.setState({ openContextPreview: (folder, url) => { steps.push(`${folder} ${url}`); } });
    await act(async () => useGuestMarksStore.getState().replaceEntries(marksOfMachine('f0f00f5875a1', [mark('ci', { directory: '/project-a' }, 'There', 'https://localhost:3000/')]), 'server-a', 'f0f00f5875a1'));
    await act(async () => host.querySelector<HTMLButtonElement>('button[data-guest-mark]')?.click());
    expect(steps).toEqual([`select ses_there ${directory}`, `${directory} https://localhost:3000/`]);
  } finally {
    useUIStore.setState(originalUI, true);
    useGitStore.setState(originalGit, true);
  }
});

test("a collapsed work row counts the time of a child session's running /btw", async () => {
  const session = (id: string): SessionGroup['sessions'][number]['session'] => ({
    id, projectID: 'project-a', title: id, directory: WORKTREE, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  });
  const child = { ...session('ses_child'), parentID: 'ses_root', metadata: { openchamber: { btwSessionID: 'ses_btw' } } };
  await act(async () => root.render(row(false, [
    { session: session('ses_root'), children: [{ session: child, children: [], worktree: null }], worktree: null },
  ])));
  const duration = () => host.querySelector('[aria-label^="Active for"]');
  expect(duration()).toBeNull();

  await act(async () => applyGlobalSessionStatusEvent(WORKTREE, {
    type: 'session.status',
    properties: { sessionID: 'ses_btw', status: { type: 'busy' }, turnStart: { at: Date.now() - 5000, source: 'host' } },
  }));
  expect(duration()).not.toBeNull();

  await act(async () => applyGlobalSessionStatusEvent(WORKTREE, { type: 'session.idle', properties: { sessionID: 'ses_btw' } }));
  expect(duration()).toBeNull();
});
