import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import type { SessionSidebarRow } from '@/components/session/sidebar/sessionSidebarRowModel';
import type { SessionGroup, SessionNode } from '@/components/session/sidebar/types';
import { ChildStoreManager } from '@/sync/child-store';
import { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } from '@/sync/global-blocking-requests';
import { applyGlobalSessionStatusEvent, replaceGlobalSessionStatusById } from '@/sync/global-session-status';
import { resetSessionActivityTiming } from '@/sync/session-activity-timing';
import { SyncRuntimeContext, type SyncRuntime } from '@/sync/sync-runtime-context';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { isWaitingPageRevealPending, takeWaitingPageReveal } from '@/sync/request-reveal';
import { setSyncRefs } from '@/sync/sync-refs';
import { applyWaitingPageEvent } from '@/sync/global-blocking-requests';
import { findCurrentRowIndex } from './mobileCurrentRow';
import { MobileSessionRow } from './MobileSessionRow';
import { MobileStatusRow } from './MobileSectionRows';
import { MOBILE_TREE_GEOMETRY } from './mobileSidebarGeometry';
import { MobileSidebarActionsProvider, type MobileSidebarActions } from './mobileSidebarState';
import { ThemeSystemContext } from '@/contexts/theme-system-context';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { EMPTY_GUEST_MARK_INDEX, marksOfMachine, type GuestMarkEntry } from '@/lib/guests/marks';
import { useGuestMarksStore } from '@/lib/guests/marks-store';
import type { InstalledGuest } from '@/lib/guests/types';

const session = (id: string, parentID?: string): Session => {
  const base: Session = {
    id,
    projectID: 'project-a',
    directory: '/project',
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  return parentID ? { ...base, parentID } : base;
};

const node = (value: Session, children: SessionNode[] = []): SessionNode => ({ session: value, children, worktree: null });
const subagentNode = (): SessionNode => ({ session: session('ses_subagent', 'ses_parent'), children: [], worktree: null });
const reviewNode = (): SessionNode => ({
  session: { ...session('ses_review'), metadata: { openchamber: { kind: 'review', originalSessionID: 'ses_parent' } } },
  children: [],
  worktree: null,
});

const parentNode = (children: SessionNode[] = [subagentNode()]): SessionNode => ({
  session: session('ses_parent'),
  children,
  worktree: null,
});

const row = (expanded?: boolean, node: SessionNode = parentNode()): Extract<SessionSidebarRow, { kind: 'session' }> => {
  const base: Extract<SessionSidebarRow, { kind: 'session' }> = {
    kind: 'session', key: 'project:session:ses_parent', estimateSize: 32,
    node, depth: 0, ownsWork: false,
    projectId: null, ownerProjectId: null, groupDirectory: '/project',
    ownerKey: null, selectionScopeKey: null, archived: false,
    renderContext: 'project', secondaryMeta: null,
  };
  return expanded === undefined ? base : { ...base, expanded };
};

let drawerCloses = 0;
const actions: MobileSidebarActions = {
  close: () => { drawerCloses += 1; },
  openProjectEdit: () => undefined,
  openNewWorktree: () => undefined,
  requestWorktreeDelete: () => undefined,
  openId: 1,
};

let win: Window;
let root: Root;
let host: HTMLElement;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

// SAFETY: the row hooks this test renders read only `runtimeKey` and `childStores`; no SDK or loaders are reached.
// The badge lookup creates directory stores without bootstrapping them, so the index answers.
const createRuntime = () => ({ runtimeKey: 'server-test', childStores: new ChildStoreManager() } as SyncRuntime);
let runtime = createRuntime();

const render = async (value: Extract<SessionSidebarRow, { kind: 'session' }>): Promise<void> => {
  await act(async () => root.render(
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <MobileSidebarActionsProvider value={actions}>
          <MobileSessionRow row={value} geometry={MOBILE_TREE_GEOMETRY} toggleParent={() => undefined} />
        </MobileSidebarActionsProvider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>,
  ));
};

const askPermissionOn = async (sessionID: string): Promise<void> => {
  await act(async () => applyGlobalBlockingRequestEvents('/project', [{
    type: 'permission.asked',
    properties: { id: `perm-${sessionID}`, sessionID, action: 'bash', resources: [] },
  }]));
};
const askPermissionOnSubagent = (): Promise<void> => askPermissionOn('ses_subagent');
const originalShowSubagentSessions = useSessionDisplayStore.getState().showSubagentSessions;
const originalSessionUI = useSessionUIStore.getState();
let opened: Array<[string, string | null | undefined]> = [];

beforeEach(() => {
  resetGlobalBlockingRequests();
  runtime = createRuntime();
  // SAFETY: the badge's tap lookup reads directory stores only; no SDK call is reached.
  setSyncRefs({} as never, runtime.childStores, '');
  drawerCloses = 0;
  opened = [];
  useSessionUIStore.setState({
    currentSessionId: null,
    setCurrentSession: async (id, directory) => { opened.push([id ?? '', directory]); },
  });
  win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement,
    Event: win.Event, MouseEvent: win.MouseEvent, MutationObserver: win.MutationObserver,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    ResizeObserver: win.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  resetGlobalBlockingRequests();
  replaceGlobalSessionStatusById(new Map());
  resetSessionActivityTiming();
  useSessionDisplayStore.setState({ showSubagentSessions: originalShowSubagentSessions });
  useSessionUIStore.setState(originalSessionUI, true);
  takeWaitingPageReveal(null);
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('a phone row runs with its linked /btw session, on its time, and clears when it settles', async () => {
  const origin = node({ ...session('ses_parent'), metadata: { openchamber: { btwSessionID: 'ses_btw' } } });
  const indicator = () => host.querySelector('[data-session-activity-indicator="running"]');
  const duration = () => host.querySelector('[aria-label^="Active for"]');
  await render(row(undefined, origin));
  expect(indicator()).toBeNull();

  await act(async () => applyGlobalSessionStatusEvent('/project', {
    type: 'session.status',
    properties: { sessionID: 'ses_btw', status: { type: 'busy' }, turnStart: { at: Date.now() - 5000, source: 'host' } },
  }));
  expect(indicator()).not.toBeNull();
  expect(duration()).not.toBeNull();

  await act(async () => applyGlobalSessionStatusEvent('/project', { type: 'session.idle', properties: { sessionID: 'ses_btw' } }));
  expect(indicator()).toBeNull();
  expect(duration()).toBeNull();
});

test('a parent row without listed children still reports a spawned child waiting on the user', async () => {
  await askPermissionOnSubagent();
  await render(row());
  expect(host.querySelector<HTMLElement>('[data-pending-request-badge="permission"]')).not.toBeNull();
  expect(host.querySelector('[aria-expanded]')).toBeNull();
});

test("a session on another machine carries the server mark named for the machine, never the machine's name as text", async () => {
  const onMachine = parentNode([node(session('ses_child', 'ses_parent'))]);
  onMachine.session = { ...onMachine.session, directory: '/nodes/f0f00f5875a1/srv/app', title: 'Fix login' };
  for (const detailed of [false, true]) {
    await render({ ...row(false, onMachine), detailed, secondaryMeta: { machineName: 'Studio', place: 'machine' } });
    // A parent row keeps its chevron, and the mark still shows.
    expect(host.querySelector('[aria-expanded]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Machine: Studio"]')).not.toBeNull();
    expect(host.textContent).not.toContain('Studio');
  }
});

test('a paused folder row on the phone asks to review trust instead of loading or retrying', async () => {
  const group: SessionGroup = { id: 'main', label: 'main', branch: null, description: null, isMain: true, worktree: null, directory: '/project', sessions: [] };
  await act(async () => root.render(
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <MobileStatusRow
          row={{ kind: 'status', key: 'status', estimateSize: 24, group, groupKey: 'project-a:main', status: { state: 'trust-paused', directory: '/nodes/f0f00f5875a1/srv/app', canGrantAccess: false } }}
          indent={0} onRetry={() => undefined} onGrantAccess={() => undefined}
        />
      </SyncRuntimeContext.Provider>
    </I18nProvider>,
  ));
  expect(host.textContent).toContain('Agents are paused until you trust this folder.');
  expect([...host.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Review and trust']);
});

test('a two-line row of a session on another machine puts the server mark before the project icon', async () => {
  const originalProjects = useProjectsStore.getState();
  useProjectsStore.setState({ projects: [{ id: 'project-a', path: '/project', icon: 'code' }] });
  // SAFETY: the project icon reads the theme only for a custom image, which this project does not have.
  const theme = {} as React.ContextType<typeof ThemeSystemContext>;
  try {
    const onMachine = node({ ...session('ses_parent'), directory: '/nodes/f0f00f5875a1/srv/app' });
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={theme}>
          <SyncRuntimeContext.Provider value={runtime}>
            <MobileSidebarActionsProvider value={actions}>
              <MobileSessionRow row={{ ...row(undefined, onMachine), projectId: 'project-a', renderContext: 'timeline-mixed', secondaryMeta: { machineName: 'Studio', place: 'machine' } }} geometry={MOBILE_TREE_GEOMETRY} toggleParent={() => undefined} />
            </MobileSidebarActionsProvider>
          </SyncRuntimeContext.Provider>
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    ));
    const mark = host.querySelector('[aria-label="Machine: Studio"]');
    const projectIcon = host.querySelector('use[href="#oc-code-box"]');
    expect(mark && projectIcon ? mark.compareDocumentPosition(projectIcon) & Node.DOCUMENT_POSITION_FOLLOWING : 0).toBeTruthy();
  } finally {
    await act(async () => useProjectsStore.setState(originalProjects, true));
  }
});

test('a two-line row names a project that only another machine has', async () => {
  const originalProjects = useProjectsStore.getState();
  useProjectsStore.setState({ projects: [{ id: 'project-a', path: '/project-a' }, { id: 'project-b', path: '/project-b' }] });
  // SAFETY: the project icon reads the theme only for a custom image, which this project does not have.
  const theme = {} as React.ContextType<typeof ThemeSystemContext>;
  try {
    const onMachine = node({ ...session('ses_parent'), directory: '/nodes/f0f00f5875a1/srv/app' });
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={theme}>
          <SyncRuntimeContext.Provider value={runtime}>
            <MobileSidebarActionsProvider value={actions}>
              <MobileSessionRow row={{ ...row(undefined, onMachine), projectId: 'machine-project', renderContext: 'timeline-mixed', secondaryMeta: { projectLabel: 'mh-proj', machineName: 'Studio', place: 'machine' } }} geometry={MOBILE_TREE_GEOMETRY} toggleParent={() => undefined} />
            </MobileSidebarActionsProvider>
          </SyncRuntimeContext.Provider>
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    ));
    const mark = host.querySelector('[aria-label="Machine: Studio"]');
    const name = Array.from(host.querySelectorAll('span[dir="auto"]')).find((entry) => entry.textContent === 'mh-proj');
    expect(mark && name ? mark.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING : 0).toBeTruthy();
  } finally {
    await act(async () => useProjectsStore.setState(originalProjects, true));
  }
});

test('a request settled while the stream was down clears once the directory store has re-read it (#6802)', async () => {
  await askPermissionOn('ses_parent');
  await render(row());
  expect(host.querySelector<HTMLElement>('[data-pending-request-badge="permission"]')).not.toBeNull();

  // The index never saw permission.replied; the store's own read found nothing pending.
  await act(async () => runtime.childStores.ensureChild('/project', { bootstrap: false }).setState({ status: 'complete', session: [row().node.session], requestCoverage: new Set([row().node.session.id]) }));
  expect(host.querySelector<HTMLElement>('[data-pending-request-badge="permission"]')).toBeNull();
});

test('an expanded parent leaves its child rows to report themselves', async () => {
  useSessionDisplayStore.setState({ showSubagentSessions: true });
  await askPermissionOnSubagent();
  await render(row(true));
  expect(host.querySelector<HTMLElement>('[data-pending-request-badge="permission"]')).toBeNull();
});

test('an expanded parent still reports a hidden subagent while its listed review reports itself', async () => {
  useSessionDisplayStore.setState({ showSubagentSessions: false });
  const mixed = parentNode([reviewNode(), subagentNode()]);
  await askPermissionOn('ses_review');
  await render(row(true, mixed));
  expect(host.querySelector<HTMLElement>('[data-pending-request-badge="permission"]')).toBeNull();

  await askPermissionOnSubagent();
  expect(host.querySelector<HTMLElement>('[data-pending-request-badge="permission"]')).not.toBeNull();
});

const tap = async (element: HTMLElement | null): Promise<void> => {
  await act(async () => element?.click());
};

test('a tap on the badge opens the hidden subagent and closes the drawer, from a badge beside the row button', async () => {
  useSessionDisplayStore.setState({ showSubagentSessions: false });
  await askPermissionOnSubagent();
  await render(row());

  const badge = host.querySelector<HTMLElement>('[data-pending-request-badge="permission"]');
  expect(badge?.tagName).toBe('BUTTON');
  expect(badge?.getAttribute('aria-label')).toBe('Permission required. Opens the session that asks');
  expect(host.querySelector('button button')).toBeNull();
  await tap(badge);
  expect(opened).toEqual([['ses_subagent', '/project']]);
  expect(drawerCloses).toBe(1);
});

test('a detailed row draws the badge over its second line, outside the row button, and holds its room there', async () => {
  useSessionDisplayStore.setState({ showSubagentSessions: false });
  await act(async () => applyWaitingPageEvent(
    { type: 'openchamber.page-waiting', properties: { sessionID: 'ses_subagent', directory: '/project', page: { id: 'call-1', title: 'Pick a layout' } } },
    () => '/project',
  ));
  await render({ ...row(), detailed: true });

  const badge = host.querySelector<HTMLElement>('[data-pending-request-badge="form"]');
  expect(badge?.tagName).toBe('BUTTON');
  expect(host.querySelector('button button')).toBeNull();
  expect(host.querySelector('button [aria-hidden="true"].invisible [aria-label="Pending question"]')).not.toBeNull();
  await tap(badge);
  expect(opened).toEqual([['ses_subagent', '/project']]);
  expect(isWaitingPageRevealPending('ses_subagent')).toBe(true);
});

test("a phone row of a machine's session shows that machine's mark and this computer's, and a tap opens only a public link", async () => {
  const MACHINE = 'f0f00f5875a1';
  const guest = (id: string, name: string): InstalledGuest => ({
    id, name, icon: 'window', source: 'path', marks: true, capabilities: { requested: ['service', 'marks'], granted: ['service', 'marks'] },
  });
  const mark = (text: string, url: string): GuestMarkEntry => ({ guestId: 'ci', target: { sessionId: 'ses_parent' }, mark: { icon: 'check', tone: 'success', text, url } });
  const pages: string[] = [];
  Object.assign(win, { open: (url: string) => { pages.push(url); return {}; } });
  const onMachine = parentNode([]);
  onMachine.session = { ...onMachine.session, directory: `/nodes/${MACHINE}/srv/app` };
  const taps = async () => {
    for (const item of host.querySelectorAll<HTMLElement>('[data-guest-mark]')) await tap(item);
  };
  useGuestMarksStore.setState({ ...EMPTY_GUEST_MARK_INDEX, runtimeKey: 'server-test', entries: [], guests: [guest('ci', 'CI Watch'), guest(`node:${MACHINE}:ci`, 'CI Watch · studio')], places: [] });
  try {
    useGuestMarksStore.getState().replaceEntries([mark('Here', 'https://ci.test/here')], 'server-test');
    useGuestMarksStore.getState().replaceEntries(marksOfMachine(MACHINE, [mark('There', 'https://ci.test/there')]), 'server-test', MACHINE);
    await render({ ...row(undefined, onMachine), secondaryMeta: { machineName: 'studio', place: 'machine' } });
    expect([...host.querySelectorAll('[data-guest-mark]')].map((item) => item.getAttribute('aria-label'))).toEqual(['CI Watch · studio: There', 'CI Watch: Here']);
    await taps();
    expect(pages).toEqual(['https://ci.test/there', 'https://ci.test/here']);

    pages.length = 0;
    await act(async () => useGuestMarksStore.getState().replaceEntries(marksOfMachine(MACHINE, [mark('There', 'https://router.lan/')]), 'server-test', MACHINE));
    await taps();
    expect(pages).toEqual(['https://ci.test/here']);
    expect(opened).toEqual([]);
  } finally {
    useGuestMarksStore.setState({ ...EMPTY_GUEST_MARK_INDEX, entries: [], guests: [], places: [] });
  }
});

test('a tap on the row away from the badge still opens the parent', async () => {
  useSessionDisplayStore.setState({ showSubagentSessions: false });
  await askPermissionOnSubagent();
  await render(row());
  await tap(host.querySelector<HTMLElement>('button.h-9'));
  expect(opened).toEqual([['ses_parent', '/project']]);
});

test('a lead row puts the lead mark in the slot of a one-line row and right before the title of a detailed one', async () => {
  const lead = parentNode([]);
  lead.session = { ...lead.session, metadata: { openchamber: { lead: { at: 1 } } } };
  await render({ ...row(undefined, lead), detailed: true });
  expect(host.querySelector('[aria-label="Lead"]')?.nextElementSibling?.textContent).toBe('ses_parent');
  await render(row(undefined, lead));
  const mark = host.querySelector('[aria-label="Lead"]');
  expect(mark).not.toBeNull();
  expect(mark?.closest('button')).toBeNull();
});

test('a one-line lead row on another machine leads with the lead, then the machine, then the title, after its chevron', async () => {
  const lead = parentNode();
  lead.session = { ...lead.session, metadata: { openchamber: { lead: { at: 1 } } } };
  await render({ ...row(false, lead), secondaryMeta: { machineName: 'island', place: 'machine' } });
  const machine = host.querySelector('[aria-label="Machine: island"]');
  const mark = host.querySelector('[aria-label="Lead"]');
  const title = Array.from(host.querySelectorAll('span')).find((span) => span.textContent === 'ses_parent');
  expect(machine).not.toBeNull();
  expect(mark?.compareDocumentPosition(machine ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(machine?.compareDocumentPosition(title ?? host) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('the row stands in for the open hidden subagent', async () => {
  useSessionDisplayStore.setState({ showSubagentSessions: false });
  await render(row());
  const rowElement = () => host.querySelector('[data-mobile-session-row="ses_parent"]');
  expect(rowElement()?.hasAttribute('data-active-session')).toBe(false);
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_subagent' }));
  expect(rowElement()?.getAttribute('data-active-session')).toBe('true');
});

test('the drawer scrolls to the deepest row above an open session that has no row of its own', () => {
  const grandchild = node(session('ses_grandchild', 'ses_subagent'));
  const subagent = node(session('ses_subagent', 'ses_parent'), [grandchild]);
  const parent = node(session('ses_parent'), [subagent]);
  const other = node(session('ses_other'));
  const rows = [
    { ...row(true, parent), key: 'parent' },
    { ...row(false, subagent), key: 'subagent', depth: 1 },
    { ...row(undefined, other), key: 'other' },
  ];
  const find = (sessionId: string) => findCurrentRowIndex(rows, { sessionId, runKey: null, projectId: null });
  expect(find('ses_grandchild')).toBe(1);
  expect(find('ses_subagent')).toBe(1);
  expect(find('ses_other')).toBe(2);
  expect(find('ses_missing')).toBe(-1);
  expect(findCurrentRowIndex([{ ...row(false, parent), key: 'parent' }, rows[2]], { sessionId: 'ses_grandchild', runKey: null, projectId: null })).toBe(0);
});

test('the drawer scrolls to the nearest listed ancestor, even when an earlier copy of a farther one holds the session', () => {
  const grandchild = node(session('ses_grandchild', 'ses_subagent'));
  const subagent = node(session('ses_subagent', 'ses_parent'), [grandchild]);
  const parent = node(session('ses_parent'), [subagent]);
  const rows = [
    { ...row(false, parent), key: 'pinned:session:ses_parent' },
    { ...row(true, parent), key: 'project:parent' },
    { ...row(false, subagent), key: 'project:subagent', depth: 1 },
  ];
  expect(findCurrentRowIndex(rows, { sessionId: 'ses_grandchild', runKey: null, projectId: null })).toBe(2);
  expect(findCurrentRowIndex(rows.slice(0, 2), { sessionId: 'ses_grandchild', runKey: null, projectId: null })).toBe(0);
});

test('the drawer scrolls to the parent row, not the worktree header above it, for an open hidden subagent', () => {
  const subagent = subagentNode();
  const parent = parentNode([subagent]);
  const group: SessionGroup = {
    id: 'worktree-a', label: 'worktree-a', branch: 'feature', description: null, isMain: false,
    worktree: null, directory: '/project-wt', sessions: [parent],
  };
  const header = (collapsed: boolean): Extract<SessionSidebarRow, { kind: 'group-header' }> => ({
    kind: 'group-header', key: 'worktree-a:header', estimateSize: 32, group, groupKey: 'worktree-a', projectId: null,
    collapsed, empty: false, allSessions: [parent.session, subagent.session], depth: 0, mixed: false, detailed: false,
  });
  const find = (rows: readonly SessionSidebarRow[]) => findCurrentRowIndex(rows, { sessionId: 'ses_subagent', runKey: null, projectId: null });
  expect(find([header(false), { ...row(false, parent), depth: 1 }])).toBe(1);
  expect(find([header(true)])).toBe(0);
});
