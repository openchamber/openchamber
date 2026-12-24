import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { MobileDraftRow, MobileRunRow, MobileWorktreeRow } from '@/apps/mobileSidebar/MobileWorkRows';
import { MOBILE_TREE_GEOMETRY } from '@/apps/mobileSidebar/mobileSidebarGeometry';
import { MobileSidebarActionsProvider, type MobileSidebarActions } from '@/apps/mobileSidebar/mobileSidebarState';
import { ThemeSystemContext } from '@/contexts/theme-system-context';
import { I18nProvider } from '@/lib/i18n';
import { parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import type { MultiRunSummary } from '@/lib/multirun/runs';
import { createProjectIdFromPath } from '@/lib/projectId';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import type { SessionDraft } from '@/stores/useSessionDraftsStore';
import { RunSidebarRow } from '../sessions/RunSidebarRow';
import type { SessionGroup } from '../types';
import { SessionDraftRow } from './SessionDraftRow';
import { WorktreeWorkRow } from './WorktreeWorkRow';

const NODE = 'f0f00f5875a1';
const CHECKOUT = `/nodes/${NODE}/srv/notes-checkout`;
const WORKTREE = `/nodes/${NODE}/srv/.wt/fix`;
const PROJECT_ID = createProjectIdFromPath(CHECKOUT);
const LOCAL = { id: 'local-app', path: '/work/app', label: 'local-app-name' };

const register = (projects: Array<typeof LOCAL>) => act(async () => useProjectsStore.setState({ projects }));
const reportMachine = (projects: Array<{ name: string; directory: string; hubProjectDirectory?: string }>) => act(async () => {
  useNodesStore.getState().applyMarks(parseNodeMarks([{
    id: NODE, name: 'island', state: 'complete', reach: 'online',
    projects: projects.map((project) => ({ ...project, path: project.directory.slice(`/nodes/${NODE}`.length) })),
  }]) ?? []);
});
const NOTES = { name: 'field-notes', directory: CHECKOUT };

const group: SessionGroup = {
  id: `node:${WORKTREE}`, label: 'fix', branch: 'fix', description: null, isMain: false, directory: WORKTREE, sessions: [],
  worktree: { path: WORKTREE, projectDirectory: CHECKOUT, branch: 'fix', label: 'fix' },
  machine: { nodeId: NODE, name: 'island', directory: WORKTREE },
};
const draftOf = (projectId: string, directory: string): SessionDraft => ({
  id: 'draft', directory, projectId, text: 'hello', mentions: [], attachments: [], createdAt: 1, updatedAt: 1,
});
const run: MultiRunSummary = {
  key: 'run', title: 'Compare', groupSlug: 'compare', lanes: [], fusions: [], memberIds: [], providerIDs: [], variants: [], createdAt: 1, lastActivity: 1,
};

const noop = () => undefined;
const actions: MobileSidebarActions = { close: noop, openProjectEdit: noop, openNewWorktree: noop, requestWorktreeDelete: noop, openId: 1 };
// SAFETY: the project icon reads the theme only for a custom image, which these projects do not have.
const theme = {} as React.ContextType<typeof ThemeSystemContext>;

const desktopRows = (projectId = PROJECT_ID, directory = CHECKOUT, draftProjectId = projectId) => ({
  worktree: <WorktreeWorkRow
    group={group} groupKey="work" projectId={projectId} depth={0} detailed mixed inPinnedZone={false} collapsed empty
    alwaysShowActions={false} mobileVariant={false} onToggle={noop} setSessionSwitcherOpen={noop}
  />,
  draft: <SessionDraftRow draft={draftOf(draftProjectId, directory)} projectId={projectId} depth={0} detailed mixed alwaysShowActions={false} mobileVariant={false} setSessionSwitcherOpen={noop} />,
  run: <RunSidebarRow
    run={run} depth={0} laneNodes={[]} blockingSessionIds={[]} detailed projectId={projectId} projectLabel="field-notes" mixed
    expansionKey="run" expanded={false} alwaysShowActions={false} toggleParent={noop}
  />,
});
const phoneRows = (projectId = PROJECT_ID, directory = CHECKOUT, draftProjectId = projectId) => ({
  worktree: <MobileWorktreeRow
    row={{ kind: 'group-header', key: 'work', estimateSize: 32, group, groupKey: 'work', projectId, collapsed: true, empty: true, allSessions: [], mixed: true, detailed: true, depth: 0 }}
    geometry={MOBILE_TREE_GEOMETRY} onToggle={noop}
  />,
  draft: <MobileDraftRow
    row={{ kind: 'draft', key: 'draft', estimateSize: 32, draft: draftOf(draftProjectId, directory), depth: 0, projectId, mixed: true, detailed: true }}
    geometry={MOBILE_TREE_GEOMETRY}
  />,
  run: <MobileRunRow
    row={{
      kind: 'run', key: 'run', estimateSize: 32, run, depth: 0, laneNodes: [], blockingSessionIds: [], projectId, projectLabel: 'field-notes',
      groupDirectory: null, renderContext: 'timeline-mixed', expansionKey: 'run', expanded: false, detailed: true,
    }}
    geometry={MOBILE_TREE_GEOMETRY} toggleParent={noop}
  />,
});

let win: Window;
let root: Root;
let host: HTMLElement;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const originalProjects = useProjectsStore.getState();
const originalNodes = useNodesStore.getState();
const originalDisplay = useSessionDisplayStore.getState();

const show = async (row: React.ReactNode): Promise<string> => {
  await act(async () => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={theme}>
        <MobileSidebarActionsProvider value={actions}>{row}</MobileSidebarActionsProvider>
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
  return host.textContent ?? '';
};

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement, HTMLIFrameElement: win.HTMLIFrameElement,
    Event: win.Event, CustomEvent: win.CustomEvent, MouseEvent: win.MouseEvent, MutationObserver: win.MutationObserver,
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
  useProjectsStore.setState(originalProjects, true);
  useNodesStore.setState(originalNodes, true);
  useSessionDisplayStore.setState(originalDisplay, true);
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  descriptors.clear();
});

for (const [surface, rows] of [['desktop', desktopRows], ['phone', phoneRows]] as const) {
  for (const kind of ['worktree', 'draft', 'run'] as const) {
    test(`a ${surface} ${kind} row prints the name of a project only a machine has, not the machine's`, async () => {
      await register([LOCAL]);
      await reportMachine([NOTES]);
      const text = await show(rows()[kind]);
      expect(text).toContain('field-notes');
      expect(text).not.toContain('island');
    });

    test(`a ${surface} ${kind} row prints no project name while there is one project in total`, async () => {
      await register([]);
      await reportMachine([NOTES]);
      expect(await show(rows()[kind])).not.toContain('field-notes');

      // The machine's checkout of the registered project is that project, not a second one.
      await register([LOCAL]);
      await reportMachine([{ ...NOTES, hubProjectDirectory: LOCAL.path }]);
      expect(await show(rows(LOCAL.id, LOCAL.path)[kind])).not.toContain(LOCAL.label);
    });
  }
}

for (const [surface, rows] of [['desktop', desktopRows], ['phone', phoneRows]] as const) {
  test(`a ${surface} draft saved under a project since removed from this computer names the machine project that lists it`, async () => {
    await register([LOCAL]);
    await reportMachine([NOTES]);
    expect(await show(rows(PROJECT_ID, CHECKOUT, createProjectIdFromPath('/work/notes')).draft)).toContain('field-notes');
  });
}

test('names follow the machine projects the sidebar shows', async () => {
  await register([]);
  await reportMachine([NOTES, { name: 'other', directory: `/nodes/${NODE}/srv/other` }]);
  expect(await show(desktopRows().draft)).toContain('field-notes');

  await register([LOCAL]);
  const localDraft = desktopRows(LOCAL.id, LOCAL.path).draft;
  expect(await show(localDraft)).toContain(LOCAL.label);
  await act(async () => useSessionDisplayStore.setState({ showOtherMachines: false }));
  expect(await show(localDraft)).not.toContain(LOCAL.label);
});
