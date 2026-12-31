import { beforeEach, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { CONTEXT_SURFACES, sortContextSurfaces } from '../lib/surfaces/registry';
import {
  forgetBrowserTabOpenedWithAddress,
  subscribeBrowserTabLoadRequests,
  wasBrowserTabOpenedWithAddress,
} from '../lib/browser/devServerWait';
import { keepFileDraft, readFileDraft, useFileDraftsStore } from '../lib/fileDrafts';
import { useFilesViewTabsStore } from './useFilesViewTabsStore';
import { useTerminalStore } from './useTerminalStore';
import { DEFAULT_CONTEXT_EDITOR_TREE_WIDTH, useUIStore } from './useUIStore';

const getContextPanelTabs = (directory: string) => useUIStore.getState().contextPanelByDirectory[directory]?.tabs ?? [];

const getTerminalTab = (directory: string) => getContextPanelTabs(directory).find((tab) => tab.mode === 'terminal');
const originalPersistOptions = useUIStore.persist.getOptions();

beforeEach(() => {
  useUIStore.setState({ contextPanelByDirectory: {}, contextZoneReturnStack: {}, contextRailOrder: [], contextZoneSizes: {}, expandedContextZone: null });
  useFileDraftsStore.setState({ drafts: {}, pendingClose: null });
  useTerminalStore.getState().clearAll();
});

describe('useUIStore preview file tabs', () => {
  const fileTabs = () => getContextPanelTabs('/repo').filter((tab) => tab.mode === 'file');

  test('keeps edge spaces in file targets, navigation, and restored tab identity', async () => {
    const paths = ['/repo/report.md', '/repo/  report.md', '/repo/report.md  '];
    for (const path of paths) {
      useUIStore.getState().openContextFile('/repo', path);
      expect(useUIStore.getState().pendingFileFocusPath).toBe(path);
    }
    useUIStore.getState().openContextFileAtLine('/repo', paths[2], 12, 3);
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'file', targetPath: paths[2], dedupeKey: paths[2] });
    expect(useUIStore.getState().pendingFileNavigation).toEqual({ path: paths[2], line: 12, column: 3 });
    expect(fileTabs().map((tab) => tab.targetPath)).toEqual(paths);
    expect(fileTabs().map((tab) => tab.id)).toEqual(paths.map((path) => `file:${path}`));
    const state = useUIStore.getState();
    useUIStore.persist.setOptions({ storage: {
      getItem: () => ({ state, version: originalPersistOptions.version }),
      setItem: () => undefined,
      removeItem: () => undefined,
    } });
    try {
      await useUIStore.persist.rehydrate();
      expect(fileTabs().map((tab) => tab.targetPath)).toEqual(paths);
      expect(fileTabs().map((tab) => tab.id)).toEqual(paths.map((path) => `file:${path}`));
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });

  test("a pinned chat's file keeps that chat's folder, and stays open there while another panel shows it", () => {
    const path = '/chat/notes.md';
    const openPaths = () => useFilesViewTabsStore.getState().byRoot['/chat']?.openPaths ?? [];
    useFilesViewTabsStore.getState().addOpenPath('/chat', path);
    for (const panel of ['/repo', '/other']) {
      useUIStore.getState().openContextFile(panel, path, { targetDirectory: '/chat' });
      expect(getContextPanelTabs(panel).map((tab) => tab.targetDirectory)).toEqual(['/chat']);
    }
    useUIStore.getState().closeContextFile('/repo', path);
    expect(openPaths()).toEqual([path]);
    useUIStore.getState().closeContextFile('/other', path);
    expect(openPaths()).toEqual([]);
  });

  test('a preview replaces the previous preview in its slot instead of adding a tab', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/kept.ts');
    store.openContextFile('/repo', '/repo/a.ts', { preview: true });
    store.openContextFile('/repo', '/repo/b.ts', { preview: true });

    expect(fileTabs().map((tab) => [tab.targetPath, tab.preview])).toEqual([
      ['/repo/kept.ts', false],
      ['/repo/b.ts', true],
    ]);
    expect(useUIStore.getState().contextPanelByDirectory['/repo'].activeTabId).toBe(fileTabs()[1].id);
  });

  test('a moved folder takes its file tabs along, in place, keeping the active one active', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/src/a.ts');
    store.openContextFile('/repo', '/repo/srcx/b.ts');
    store.openContextFile('/repo', '/repo/src/deep/c.ts', { preview: true });

    store.moveContextFilePaths('/repo', '/repo/src', '/repo/lib/src');

    expect(fileTabs().map((tab) => [tab.targetPath, tab.preview])).toEqual([
      ['/repo/lib/src/a.ts', false],
      ['/repo/srcx/b.ts', false],
      ['/repo/lib/src/deep/c.ts', true],
    ]);
    expect(useUIStore.getState().contextPanelByDirectory['/repo'].activeTabId).toBe(fileTabs()[2].id);
    expect(fileTabs()[2].id).toBe('file:/repo/lib/src/deep/c.ts');
  });

  test('a draft waiting for a space moves its tabs in its own panel and the editor\'s files under the space', () => {
    const space = '/spaces/a1b2c3d4e5f6/repo';
    const store = useUIStore.getState();
    store.openContextFile('/repo', `${space}/src/a.ts`);
    useFilesViewTabsStore.getState().addOpenPath(space, `${space}/src/a.ts`);

    store.moveContextFilePaths('/repo', `${space}/src/a.ts`, `${space}/lib/a.ts`, space);

    expect(fileTabs().map((tab) => tab.targetPath)).toEqual([`${space}/lib/a.ts`]);
    expect(useFilesViewTabsStore.getState().byRoot[space]?.openPaths).toEqual([`${space}/lib/a.ts`]);
  });

  test('a moved tab replaces a stale tab already open at its destination', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/lib/a.ts');
    store.openContextFile('/repo', '/repo/src/a.ts');

    store.moveContextFilePaths('/repo', '/repo/src/a.ts', '/repo/lib/a.ts');

    expect(fileTabs().map((tab) => tab.targetPath)).toEqual(['/repo/lib/a.ts']);
    expect(useUIStore.getState().contextPanelByDirectory['/repo'].activeTabId).toBe('file:/repo/lib/a.ts');
  });

  test('a regular open, an explicit pin, or a preview of an open file keeps the tab', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/a.ts', { preview: true });
    store.openContextFile('/repo', '/repo/a.ts');
    expect(fileTabs().map((tab) => tab.preview)).toEqual([false]);

    store.openContextFile('/repo', '/repo/b.ts', { preview: true });
    store.pinContextPanelTab('/repo', fileTabs()[1].id);
    store.openContextFile('/repo', '/repo/c.ts', { preview: true });
    store.openContextFile('/repo', '/repo/a.ts', { preview: true });

    expect(fileTabs().map((tab) => [tab.targetPath, tab.preview])).toEqual([
      ['/repo/a.ts', false],
      ['/repo/b.ts', false],
      ['/repo/c.ts', true],
    ]);
  });

  test('a preview holding unsaved text stays open as a regular tab when the next preview opens', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/a.ts', { preview: true });
    useFilesViewTabsStore.getState().addOpenPath('/repo', '/repo/a.ts');
    keepFileDraft('/repo/a.ts', { draft: 'edited', lineEnding: '\n' });

    store.openContextFile('/repo', '/repo/b.ts', { preview: true });

    expect(fileTabs().map((tab) => [tab.targetPath, tab.preview])).toEqual([
      ['/repo/a.ts', false],
      ['/repo/b.ts', true],
    ]);
    expect(useFilesViewTabsStore.getState().byRoot['/repo']?.openPaths).toContain('/repo/a.ts');
    expect(readFileDraft('/repo/a.ts')?.draft).toBe('edited');
  });

  test('closing a file tab drops its unsaved text, and only its own', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/a.ts');
    store.openContextFile('/repo', '/repo/b.ts');
    keepFileDraft('/repo/a.ts', { draft: 'edited a', lineEnding: '\n' });
    keepFileDraft('/repo/b.ts', { draft: 'edited b', lineEnding: '\n' });

    store.closeContextFile('/repo', '/repo/a.ts');

    expect(readFileDraft('/repo/a.ts')).toBeNull();
    expect(readFileDraft('/repo/b.ts')?.draft).toBe('edited b');
  });
});

describe('useUIStore Tracker tabs', () => {
  const trackerTabs = () => getContextPanelTabs('/repo').filter((tab) => tab.mode === 'pr');
  const pull = { url: 'https://github.com/acme/app/pull/42', key: 'github.com/acme/app#42', label: '#42', targetDirectory: null };

  test('an item opens beside the branch tab, once per item', () => {
    const store = useUIStore.getState();
    store.openTrackerItem('/repo', pull);
    store.openTrackerItem('/repo', { ...pull, url: 'https://github.com/acme/app/pull/42/files' });

    expect(trackerTabs().map((tab) => [tab.targetPath, tab.label])).toEqual([
      [null, null],
      ['https://github.com/acme/app/pull/42/files', '#42'],
    ]);
    expect(useUIStore.getState().contextPanelByDirectory['/repo'].activeTabId).toBe(trackerTabs()[1].id);
  });

  test('the branch tab never closes, and closing every item leaves it', () => {
    const store = useUIStore.getState();
    store.openTrackerItem('/repo', pull);
    store.openTrackerItem('/repo', { ...pull, url: 'https://github.com/acme/app/issues/7', key: 'github.com/acme/app#7', label: '#7' });

    store.closeContextPanelTabs('/repo', trackerTabs().map((tab) => tab.id));

    expect(trackerTabs().map((tab) => tab.targetPath)).toEqual([null]);
  });

  test('an item keeps the project it is read through, unless it is the panel own', () => {
    const store = useUIStore.getState();
    store.openTrackerItem('/repo', { ...pull, targetDirectory: '/other/' });
    store.openTrackerItem('/repo', { ...pull, url: 'https://github.com/acme/app/issues/7', key: 'github.com/acme/app#7', label: '#7', targetDirectory: '/repo' });

    expect(trackerTabs().map((tab) => tab.targetDirectory)).toEqual([null, '/other', null]);
  });

  test("another project's Changes are saved as the panel's own, items keep their project", () => {
    const saved: string[] = [];
    useUIStore.persist.setOptions({ storage: {
      getItem: () => null,
      setItem: (_name, value) => { saved.push(JSON.stringify(value)); },
      removeItem: () => undefined,
    } });
    try {
      const store = useUIStore.getState();
      store.openTrackerItem('/repo', { ...pull, targetDirectory: '/other' });
      store.openContextPanelTab('/repo', { mode: 'diff', diffScope: 'pr', targetDirectory: '/other' });

      const persisted = z.object({ state: z.object({ contextPanelByDirectory: z.record(z.string(), z.object({
        tabs: z.array(z.object({ mode: z.string(), targetDirectory: z.string().nullable() })),
      })) }) }).parse(JSON.parse(saved[saved.length - 1] ?? 'null'));
      const tabs = persisted.state.contextPanelByDirectory['/repo']?.tabs ?? [];
      expect(tabs.find((tab) => tab.mode === 'diff')?.targetDirectory).toBeNull();
      expect(tabs.filter((tab) => tab.mode === 'pr').map((tab) => tab.targetDirectory)).toEqual([null, '/other']);
      expect(getContextPanelTabs('/repo').find((tab) => tab.mode === 'diff')?.targetDirectory).toBe('/other');
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });

  test("another project's Changes give way to this project's from the rail", () => {
    const store = useUIStore.getState();
    store.openContextPanelTab('/repo', { mode: 'diff', diffScope: 'pr', targetDirectory: '/other' });
    expect(getContextPanelTabs('/repo').find((tab) => tab.mode === 'diff')?.targetDirectory).toBe('/other');

    store.openContextSurface('/repo', 'git');

    const gitTab = getContextPanelTabs('/repo').find((tab) => tab.mode === 'git');
    expect(gitTab?.targetDirectory).toBeNull();
    expect(useUIStore.getState().contextPanelByDirectory['/repo'].activeTabId).toBe(gitTab?.id ?? '');
  });
});

describe('useUIStore context panel tabs', () => {
  test('opens a plugin surface tab', () => {
    useUIStore.getState().openContextPanelTab('/repo', {
      mode: 'plugin:hello',
      label: 'Hello',
    });
    const tabs = useUIStore.getState().contextPanelByDirectory['/repo']?.tabs ?? [];
    expect(tabs).toHaveLength(1);
    expect(tabs[0]?.mode).toBe('plugin:hello');
    expect(tabs[0]?.label).toBe('Hello');
  });

  test('opening Changes from a PR walkthrough retains PR scope through normalization', () => {
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'diff', diffScope: 'working' });
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'walkthrough' });
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'diff', diffScope: 'pr' });
    const gitTabs = getContextPanelTabs('/repo').filter((tab) => tab.mode === 'git');
    expect(gitTabs).toHaveLength(1);
    expect(gitTabs[0].diffScope).toBe('pr');
    expect(useUIStore.getState().contextPanelByDirectory['/repo'].activeTabId).toBe(gitTabs[0].id);
  });

  test('leaves the scope to the view when Changes opens without one', () => {
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'diff' });
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'file', targetPath: '/repo/README.md' });
    expect(getContextPanelTabs('/repo').find((tab) => tab.mode === 'git')?.diffScope).toBeNull();

    useUIStore.getState().openContextPanelTab('/repo', { mode: 'diff', stagedDiff: true });
    expect(getContextPanelTabs('/repo').find((tab) => tab.mode === 'git')?.diffScope).toBe('staged');
  });

  test('preserves Commit mode when context tabs are normalized', () => {
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'diff', diffScope: 'commit' });
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'file', targetPath: '/repo/README.md' });
    const gitTab = getContextPanelTabs('/repo').find((tab) => tab.mode === 'git');
    expect(gitTab?.diffScope).toBe('commit');
  });

  test('updates readOnly when an existing chat tab is reopened', () => {
    const directory = '/repo';

    useUIStore.getState().openContextPanelTab(directory, {
      mode: 'chat',
      dedupeKey: 'session:ses_1',
      label: 'Session',
      readOnly: true,
    });

    useUIStore.getState().openContextPanelTab(directory, {
      mode: 'chat',
      dedupeKey: 'session:ses_1',
      label: 'Session',
      readOnly: false,
    });

    const tabs = useUIStore.getState().contextPanelByDirectory[directory]?.tabs ?? [];
    expect(tabs).toHaveLength(1);
    expect(tabs[0]?.readOnly).toBe(false);
  });

  test('opens an agent-shown plan in the Project knowledge surface, not a plan tab', () => {
    useUIStore.setState({ projectContextTab: 'notes', projectKnowledgePlanRequest: null });

    useUIStore.getState().openProjectKnowledgePlan('/repo', 'path_repo', 'plan-1');

    const state = useUIStore.getState();
    expect(state.projectContextTab).toBe('plans');
    expect(state.projectKnowledgePlanRequest).toEqual({ projectContextId: 'path_repo', planId: 'plan-1' });
    const tabs = getContextPanelTabs('/repo');
    expect(tabs.map((tab) => tab.mode)).toEqual(['notes']);
    expect(state.contextPanelByDirectory['/repo'].activeTabId).toBe(tabs[0].id);

    state.clearProjectKnowledgePlanRequest();
    expect(useUIStore.getState().projectKnowledgePlanRequest).toBeNull();
  });

  test('drops persisted plan tabs: saved plans open in Project knowledge and plan mode is gone', () => {
    const directory = '/repo';
    const planTab = (id: string, projectPlanId: string | null, projectPlanRef: { id: string; path: string } | null) => ({
      id,
      mode: 'plan',
      targetPath: null,
      projectPlanId,
      projectPlanRef,
      dedupeKey: id,
      label: 'Plan',
      sessionTitleFallback: null,
      readOnly: false,
      stagedDiff: false,
      diffScope: null,
      touchedAt: 1,
    });
    const persisted = {
      contextPanelByDirectory: {
        [directory]: {
          isOpen: true,
          expanded: false,
          touchedAt: 1,
          activeTabId: 'plan:proj_1:plan-1',
          tabs: [
            planTab('plan:proj_1:plan-1', 'plan-1', { id: 'proj_1', path: '/repo' }),
            planTab('plan', null, null),
          ],
        },
      },
    };

    // SAFETY: the object mirrors the persisted context-panel shape exactly;
    // setState bypasses the persist middleware's typing, not its migration.
    useUIStore.setState(persisted as never);
    // Sanitization runs whenever panel state is touched, as on rehydrate.
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });

    const tabs = useUIStore.getState().contextPanelByDirectory[directory]?.tabs ?? [];
    expect(tabs.map((tab) => tab.mode)).toEqual(['git']);
  });

  test('ignores width fractions persisted by older builds', async () => {
    const directory = '/repo';
    useUIStore.persist.setOptions({ storage: {
      getItem: () => ({
        version: 20,
        state: {
          contextPanelByDirectory: {
            [directory]: {
              isOpen: true,
              expanded: false,
              widthByMode: { walkthrough: 800 },
              widthFractionByMode: {
                diff: 0,
                file: 1.25,
                context: Number.NaN,
                plan: '0.4',
                chat: 0.4,
                walkthrough: 0.8,
              },
              touchedAt: 1,
              activeTabId: null,
              tabs: [],
            },
          },
        },
      }),
      setItem: () => undefined,
      removeItem: () => undefined,
    } });

    try {
      useUIStore.setState(useUIStore.getInitialState(), true);
      await useUIStore.persist.rehydrate();

      const panel = useUIStore.getState().contextPanelByDirectory[directory];
      expect(panel).not.toHaveProperty('widthFractionByMode');
      expect(panel).not.toHaveProperty('widthByMode');
      expect(useUIStore.getState().contextZoneSizes).toEqual({});
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });

  test('an open Changes tab saved by older builds reopens as the Git surface with its scope and file', async () => {
    const directory = '/repo';
    const legacyTab = (id: string, mode: string, extra: Record<string, unknown> = {}) => ({
      id, mode, dedupeKey: mode, targetPath: null, label: null, touchedAt: 1, ...extra,
    });
    useUIStore.persist.setOptions({ storage: {
      getItem: () => ({
        version: 20,
        state: {
          contextPanelByDirectory: {
            [directory]: {
              isOpen: false,
              expanded: false,
              touchedAt: 1,
              activeTabId: 'git',
              zones: { left: { isOpen: true, expanded: false, activeTabId: 'diff' } },
              tabs: [
                legacyTab('git', 'git'),
                legacyTab('diff', 'diff', { targetPath: 'src/app.ts', diffScope: 'commit' }),
              ],
            },
          },
        },
      }),
      setItem: () => undefined,
      removeItem: () => undefined,
    } });

    try {
      useUIStore.setState(useUIStore.getInitialState(), true);
      await useUIStore.persist.rehydrate();

      const panel = useUIStore.getState().contextPanelByDirectory[directory];
      expect(panel?.tabs.map((tab) => [tab.id, tab.diffScope, tab.targetPath])).toEqual([['git', 'commit', 'src/app.ts']]);
      expect(panel?.zones?.left).toEqual({ isOpen: true, expanded: false, activeTabId: 'git' });
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });

  test('stores a terminal target under the host directory without creating a target root', () => {
    useUIStore.getState().openContextPanelTab('/repo-worktree', {
      mode: 'terminal',
      targetDirectory: '/repo',
    });

    const worktreeState = useUIStore.getState().contextPanelByDirectory['/repo-worktree'];
    const terminalTab = getTerminalTab('/repo-worktree');

    expect(worktreeState?.activeTabId).toBe('terminal');
    expect(worktreeState?.tabs).toHaveLength(1);
    expect(terminalTab?.targetDirectory).toBe('/repo');
    expect(useUIStore.getState().contextPanelByDirectory['/repo']).toBe(undefined);
  });

  test('normalizes terminal targets and canonicalizes same-host targets to null', () => {
    useUIStore.getState().openContextPanelTab('/repo-worktree//', {
      mode: 'terminal',
      targetDirectory: ' \\repo\\nested\\ ',
    });

    let terminalTab = getTerminalTab('/repo-worktree');
    expect(terminalTab?.targetDirectory).toBe('/repo/nested');

    useUIStore.getState().openContextPanelTab('/repo-worktree//', {
      mode: 'terminal',
      targetDirectory: '/repo-worktree',
    });

    terminalTab = getTerminalTab('/repo-worktree');
    expect(terminalTab?.targetDirectory).toBe(null);
  });

  test('a chat tab keeps its own session directory under the host directory', () => {
    useUIStore.getState().openContextPanelTab('/repo', {
      mode: 'chat',
      dedupeKey: 'session:ses_1',
      targetDirectory: '/other-project/',
    });

    const chatTab = getContextPanelTabs('/repo').find((tab) => tab.mode === 'chat');
    expect(chatTab?.targetDirectory).toBe('/other-project');
    expect(useUIStore.getState().contextPanelByDirectory['/other-project']).toBe(undefined);

    // A chat tab opened without a directory carries none, and a mode that
    // always works in the panel's own directory never does.
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'chat', dedupeKey: 'session:ses_2' });
    useUIStore.getState().openContextPanelTab('/repo', { mode: 'git', targetDirectory: '/other-project' });

    const tabs = getContextPanelTabs('/repo');
    expect(tabs.find((tab) => tab.dedupeKey === 'session:ses_2')?.targetDirectory).toBe(null);
    expect(tabs.find((tab) => tab.mode === 'git')?.targetDirectory).toBe(null);
  });

  test('persisted chat tabs keep a normalized session directory through rehydration', async () => {
    const persistedTab = {
      targetPath: null,
      label: null,
      sessionTitleFallback: null,
      readOnly: false,
      stagedDiff: false,
      diffScope: null,
      touchedAt: 1,
    };
    useUIStore.persist.setOptions({ storage: {
      getItem: () => ({
        version: 20,
        state: {
          contextPanelByDirectory: {
            '/repo': {
              isOpen: true,
              expanded: false,
              widthByMode: {},
              touchedAt: 1,
              activeTabId: 'chat:session:ses_1',
              tabs: [
                { ...persistedTab, id: 'chat:session:ses_1', mode: 'chat', dedupeKey: 'session:ses_1', targetDirectory: '/other-project/' },
                { ...persistedTab, id: 'chat:session:ses_2', mode: 'chat', dedupeKey: 'session:ses_2', targetDirectory: 42 },
                { ...persistedTab, id: 'git', mode: 'git', dedupeKey: 'git', targetDirectory: '/other-project' },
              ],
            },
          },
        },
      }),
      setItem: () => undefined,
      removeItem: () => undefined,
    } });

    try {
      useUIStore.setState(useUIStore.getInitialState(), true);
      await useUIStore.persist.rehydrate();

      const tabs = getContextPanelTabs('/repo');
      expect(tabs.find((tab) => tab.dedupeKey === 'session:ses_1')?.targetDirectory).toBe('/other-project');
      expect(tabs.find((tab) => tab.dedupeKey === 'session:ses_2')?.targetDirectory).toBe(null);
      expect(tabs.find((tab) => tab.mode === 'git')?.targetDirectory).toBe(null);
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });

  test('reopening a terminal tab with null clears a previous target directory', () => {
    useUIStore.getState().openContextPanelTab('/repo-worktree', {
      mode: 'terminal',
      targetDirectory: '/repo',
    });
    useUIStore.getState().openContextPanelTab('/repo-worktree', {
      mode: 'terminal',
      targetDirectory: null,
    });

    const terminalTab = getTerminalTab('/repo-worktree');
    expect(terminalTab?.targetDirectory).toBe(null);
  });

  test('legacy terminal tabs without a target directory sanitize to null on touch', () => {
    // SAFETY: the object mirrors the persisted context-panel shape exactly;
    // setState bypasses the persist middleware's typing, not its migration.
    useUIStore.setState({
      contextPanelByDirectory: {
        '/repo-worktree': {
          isOpen: true,
          expanded: false,
          touchedAt: 1,
          activeTabId: 'terminal',
          tabs: [
            {
              id: 'terminal',
              mode: 'terminal',
              targetPath: null,
              dedupeKey: 'terminal',
              label: null,
              sessionTitleFallback: null,
              readOnly: false,
              stagedDiff: false,
              diffScope: null,
              touchedAt: 1,
            },
          ],
        },
      },
    } as never);

    useUIStore.getState().openContextPanelTab('/repo-worktree', { mode: 'diff' });

    const terminalTab = getTerminalTab('/repo-worktree');
    expect(terminalTab?.targetDirectory).toBe(null);
  });

  test('persisted terminal tabs keep a normalized target through a rehydration-like touch', () => {
    // SAFETY: the object mirrors the persisted context-panel shape exactly;
    // setState bypasses the persist middleware's typing, not its migration.
    useUIStore.setState({
      contextPanelByDirectory: {
        '/repo-worktree': {
          isOpen: true,
          expanded: false,
          touchedAt: 1,
          activeTabId: 'terminal',
          tabs: [
            {
              id: 'terminal',
              mode: 'terminal',
              targetPath: null,
              targetDirectory: ' \\repo\\nested\\ ',
              dedupeKey: 'terminal',
              label: null,
              sessionTitleFallback: null,
              readOnly: false,
              stagedDiff: false,
              diffScope: null,
              touchedAt: 1,
            },
          ],
        },
      },
    } as never);

    useUIStore.getState().openContextPanelTab('/repo-worktree', { mode: 'diff' });

    const terminalTab = getTerminalTab('/repo-worktree');
    expect(terminalTab?.targetDirectory).toBe('/repo/nested');
  });

  test('ignores targetDirectory on modes that work in the panel directory, sanitized tabs too', () => {
    useUIStore.getState().openContextPanelTab('/repo-worktree', {
      mode: 'git',
      targetDirectory: '/repo',
    });

    const gitTab = getContextPanelTabs('/repo-worktree').find((tab) => tab.mode === 'git');
    expect(gitTab?.targetDirectory).toBe(null);

    // SAFETY: the object mirrors the persisted context-panel shape exactly;
    // setState bypasses the persist middleware's typing, not its migration.
    useUIStore.setState({
      contextPanelByDirectory: {
        '/repo-worktree': {
          isOpen: true,
          expanded: false,
          touchedAt: 1,
          activeTabId: 'git',
          tabs: [
            {
              id: 'git',
              mode: 'git',
              targetPath: null,
              targetDirectory: '/stale',
              dedupeKey: 'git',
              label: null,
              sessionTitleFallback: null,
              readOnly: false,
              stagedDiff: false,
              diffScope: null,
              touchedAt: 1,
            },
          ],
        },
      },
    } as never);

    useUIStore.getState().openContextPanelTab('/repo-worktree', { mode: 'terminal' });

    const sanitizedGitTab = getContextPanelTabs('/repo-worktree').find((tab) => tab.mode === 'git');
    expect(sanitizedGitTab?.targetDirectory).toBe(null);
  });
});

describe('useUIStore browser tabs opened with an address', () => {
  const url = 'http://localhost:5173/';
  const tabID = `browser:${url}`;

  test('a new tab counts as opened now, so its first load may wait for the server', () => {
    forgetBrowserTabOpenedWithAddress('/repo', tabID);
    useUIStore.getState().openContextPreview('/repo', url);
    expect(wasBrowserTabOpenedWithAddress('/repo', tabID)).toBe(true);
    expect(wasBrowserTabOpenedWithAddress('/other', tabID)).toBe(false);
    forgetBrowserTabOpenedWithAddress('/repo', tabID);
  });

  test('opening the address of an existing tab asks that tab to load it again', () => {
    useUIStore.getState().openContextBrowser('/repo', url);
    forgetBrowserTabOpenedWithAddress('/repo', tabID);
    const requested: string[] = [];
    const elsewhere: string[] = [];
    const stop = subscribeBrowserTabLoadRequests('/repo', tabID, (next) => requested.push(next));
    const stopElsewhere = subscribeBrowserTabLoadRequests('/other', tabID, (next) => elsewhere.push(next));

    useUIStore.getState().openContextPreview('/repo', url);
    useUIStore.getState().openContextBrowser('/repo', url);

    expect(requested).toEqual([url, url]);
    expect(elsewhere).toEqual([]);
    // Loaded through the request, not marked: a later remount still counts as restored.
    expect(wasBrowserTabOpenedWithAddress('/repo', tabID)).toBe(false);
    stop();
    stopElsewhere();
  });

  test('an agent tab opened with an address counts as opened now', () => {
    const agentTabID = useUIStore.getState().openAgentBrowserTab('/repo', url, 'ses_1');
    expect(agentTabID === null).toBe(false);
    expect(wasBrowserTabOpenedWithAddress('/repo', agentTabID ?? '')).toBe(true);
    forgetBrowserTabOpenedWithAddress('/repo', agentTabID ?? '');
  });
});

describe('useUIStore openContextSurface', () => {
  const directory = '/repo';

  test('opens a fresh singleton tab when none of that mode exists', () => {
    useUIStore.getState().openContextSurface(directory, 'diff');

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.isOpen).toBe(true);
    expect(state?.tabs.map((tab) => tab.mode)).toEqual(['git']);
  });

  test('activates the existing tab of the requested mode instead of duplicating it', () => {
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });
    useUIStore.getState().openContextPanelTab(directory, { mode: 'file', targetPath: '/repo/a.ts' });

    useUIStore.getState().openContextSurface(directory, 'diff');

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.tabs.filter((tab) => tab.mode === 'git')).toHaveLength(1);
    expect(state?.activeTabId).toBe('git');
    expect(state?.isOpen).toBe(true);
  });

  test('toggles the panel closed when the requested mode is already active and open', () => {
    useUIStore.getState().openContextSurface(directory, 'diff');
    useUIStore.getState().openContextSurface(directory, 'diff');

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.isOpen).toBe(false);
    expect(state?.tabs.map((tab) => tab.mode)).toEqual(['git']);
  });

  test('does nothing for content-driven modes without existing content', () => {
    useUIStore.getState().openContextSurface(directory, 'chat');

    expect(useUIStore.getState().contextPanelByDirectory[directory]).toBe(undefined);
  });

  test('opens an empty editor tab that a real file later replaces', () => {
    useUIStore.getState().openContextSurface(directory, 'file');

    let state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.isOpen).toBe(true);
    expect(state?.tabs.map((tab) => tab.mode)).toEqual(['file']);
    expect(state?.tabs[0]?.targetPath).toBe(null);

    useUIStore.getState().openContextFile(directory, '/repo/a.ts');

    state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.tabs.filter((tab) => tab.mode === 'file')).toHaveLength(1);
    expect(state?.tabs.find((tab) => tab.mode === 'file')?.targetPath).toBe('/repo/a.ts');
  });

  test('activates the most recently touched tab of a content-driven mode', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextFile(directory, '/repo/b.ts');
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });

    useUIStore.getState().openContextSurface(directory, 'file');

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    const activeTab = state?.tabs.find((tab) => tab.id === state.activeTabId);
    expect(activeTab?.mode).toBe('file');
    expect(activeTab?.targetPath).toBe('/repo/b.ts');
  });

  test('reopening the file surface with no file open reveals the hidden file tree', () => {
    useUIStore.setState({ contextEditorTreeVisible: false });

    useUIStore.getState().openContextSurface(directory, 'file');

    expect(useUIStore.getState().contextEditorTreeVisible).toBe(true);
  });

  test('reopening the file surface with a file open keeps the file tree hidden', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });
    useUIStore.setState({ contextEditorTreeVisible: false });

    useUIStore.getState().openContextSurface(directory, 'file');

    expect(useUIStore.getState().contextEditorTreeVisible).toBe(false);
  });

  test('opening the terminal surface clears a stale target on the singleton tab', () => {
    useUIStore.getState().openContextPanelTab(directory, {
      mode: 'terminal',
      targetDirectory: '/repo-target',
    });

    useUIStore.getState().openContextSurface(directory, 'terminal');

    const terminalTab = getTerminalTab(directory);
    expect(terminalTab?.targetDirectory).toBe(null);
  });

  test('opening the terminal surface retains the target when the target directory still has a running project action', () => {
    // Revisit design: manual terminal open no longer clears a still-live
    // project-action target just to force the host shell back into view.
    useTerminalStore.getState().ensureDirectory('/repo-target');
    const targetTabId = useTerminalStore.getState().getDirectoryState('/repo-target')!.tabs[0]!.id;
    useTerminalStore.getState().setTabPurpose('/repo-target', targetTabId, {
      type: 'project-action',
      actionId: 'build',
      executionId: 'exec-1',
    });
    useTerminalStore.getState().setTabLifecycle('/repo-target', targetTabId, 'running', { expectedExecutionId: 'exec-1' });

    useUIStore.getState().openContextPanelTab(directory, {
      mode: 'terminal',
      targetDirectory: '/repo-target',
    });
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });

    useUIStore.getState().openContextSurface(directory, 'terminal');

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    const terminalTab = getTerminalTab(directory);
    expect(state?.activeTabId).toBe('terminal');
    expect(state?.isOpen).toBe(true);
    expect(terminalTab?.targetDirectory).toBe('/repo-target');
  });

  test('opening the terminal surface retains the target for a hydrated idle project-action placeholder', () => {
    useTerminalStore.getState().ensureDirectory('/repo-target');
    const targetTabId = useTerminalStore.getState().getDirectoryState('/repo-target')!.tabs[0]!.id;
    useTerminalStore.getState().setTabPurpose('/repo-target', targetTabId, {
      type: 'project-action',
      actionId: 'build',
      executionId: null,
    });

    useUIStore.getState().openContextPanelTab(directory, {
      mode: 'terminal',
      targetDirectory: '/repo-target',
    });

    useUIStore.getState().openContextSurface(directory, 'terminal');

    const terminalTab = getTerminalTab(directory);
    expect(terminalTab?.targetDirectory).toBe('/repo-target');
  });

  test('opening the terminal surface clears the target when every action tab in the target directory is exited', () => {
    useTerminalStore.getState().ensureDirectory('/repo-target');
    const firstTargetTabId = useTerminalStore.getState().getDirectoryState('/repo-target')!.tabs[0]!.id;
    useTerminalStore.getState().setTabPurpose('/repo-target', firstTargetTabId, {
      type: 'project-action',
      actionId: 'build',
      executionId: 'exec-1',
    });
    useTerminalStore.getState().setTabLifecycle('/repo-target', firstTargetTabId, 'exited', { expectedExecutionId: 'exec-1' });
    const secondTargetTabId = useTerminalStore.getState().createTab('/repo-target');
    useTerminalStore.getState().setTabPurpose('/repo-target', secondTargetTabId, {
      type: 'project-action',
      actionId: 'test',
      executionId: 'exec-2',
    });
    useTerminalStore.getState().setTabLifecycle('/repo-target', secondTargetTabId, 'exited', { expectedExecutionId: 'exec-2' });

    useUIStore.getState().openContextPanelTab(directory, {
      mode: 'terminal',
      targetDirectory: '/repo-target',
    });

    useUIStore.getState().openContextSurface(directory, 'terminal');

    const terminalTab = getTerminalTab(directory);
    expect(terminalTab?.targetDirectory).toBe(null);
  });

  test('opening the terminal surface clears the target when the target directory has no terminal state', () => {
    useUIStore.getState().openContextPanelTab(directory, {
      mode: 'terminal',
      targetDirectory: '/repo-target',
    });

    useUIStore.getState().openContextSurface(directory, 'terminal');

    const terminalTab = getTerminalTab(directory);
    expect(terminalTab?.targetDirectory).toBe(null);
  });
});

describe('useUIStore file editor visibility', () => {
  const directory = '/repo';

  beforeEach(() => {
    useUIStore.setState({ contextEditorVisible: true, contextEditorTreeVisible: true });
  });

  test('hiding the editor keeps the open file tabs', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextFile(directory, '/repo/b.ts');

    useUIStore.getState().toggleContextEditor();

    const state = useUIStore.getState();
    expect(state.contextEditorVisible).toBe(false);
    expect(state.contextPanelByDirectory[directory]?.tabs.filter((tab) => tab.mode === 'file')).toHaveLength(2);
  });

  test('the editor and the tree are never hidden together', () => {
    useUIStore.getState().toggleContextEditor();
    useUIStore.getState().toggleContextEditorTree();
    expect(useUIStore.getState().contextEditorTreeVisible).toBe(false);
    expect(useUIStore.getState().contextEditorVisible).toBe(true);

    useUIStore.getState().toggleContextEditor();
    expect(useUIStore.getState().contextEditorVisible).toBe(false);
    expect(useUIStore.getState().contextEditorTreeVisible).toBe(true);
  });

  test('opening a file shows a hidden editor', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().toggleContextEditor();

    useUIStore.getState().openContextFile(directory, '/repo/b.ts');

    expect(useUIStore.getState().contextEditorVisible).toBe(true);
  });

  test('picking the already active file tab shows a hidden editor', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    const activeTabId = useUIStore.getState().contextPanelByDirectory[directory]?.activeTabId;
    if (!activeTabId) throw new Error('expected an active tab');
    useUIStore.getState().toggleContextEditor();

    useUIStore.getState().setActiveContextPanelTab(directory, activeTabId);

    expect(useUIStore.getState().contextEditorVisible).toBe(true);
  });

  test('a background file upsert leaves a hidden editor hidden', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().toggleContextEditor();

    useUIStore.getState().openContextPanelTab(directory, { mode: 'file', targetPath: '/repo/b.ts' }, { reveal: false });

    expect(useUIStore.getState().contextEditorVisible).toBe(false);
  });
});

describe('useUIStore closeContextPanelTab surface stability', () => {
  const directory = '/repo';

  test('closing an active file tab activates another file tab, not another surface', () => {
    useUIStore.getState().openContextPanelTab(directory, { mode: 'terminal' });
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextFile(directory, '/repo/b.ts');

    const stateBefore = useUIStore.getState().contextPanelByDirectory[directory];
    const activeTabId = stateBefore?.activeTabId as string;
    useUIStore.getState().closeContextPanelTab(directory, activeTabId);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    const activeTab = state?.tabs.find((tab) => tab.id === state.activeTabId);
    expect(activeTab?.mode).toBe('file');
    expect(activeTab?.targetPath).toBe('/repo/a.ts');
    expect(state?.isOpen).toBe(true);
  });

  test('closing the last tab of the active surface closes the panel', () => {
    useUIStore.getState().openContextPanelTab(directory, { mode: 'terminal' });
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });

    const stateBefore = useUIStore.getState().contextPanelByDirectory[directory];
    const activeTabId = stateBefore?.activeTabId;
    if (!activeTabId) throw new Error('expected an active tab');
    useUIStore.getState().closeContextPanelTab(directory, activeTabId);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.isOpen).toBe(false);
    expect(state?.tabs.map((tab) => tab.mode)).toEqual(['terminal']);
  });

  test('closing the last file tab keeps the file surface on its empty editor tab and the tree as the user left it', () => {
    useUIStore.getState().openContextPanelTab(directory, { mode: 'terminal' });
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.setState({ contextEditorTreeVisible: false });

    const stateBefore = useUIStore.getState().contextPanelByDirectory[directory];
    const fileTabId = stateBefore?.tabs.find((tab) => tab.mode === 'file')?.id;
    if (!fileTabId) throw new Error('expected a file tab');
    useUIStore.getState().closeContextPanelTab(directory, fileTabId);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    const activeTab = state?.tabs.find((tab) => tab.id === state.activeTabId);
    expect(state?.isOpen).toBe(true);
    expect(activeTab?.mode).toBe('file');
    expect(activeTab?.targetPath).toBe(null);
    expect(state?.tabs.map((tab) => tab.mode)).toEqual(['terminal', 'file']);
    expect(useUIStore.getState().contextEditorTreeVisible).toBe(false);

    useUIStore.getState().openContextFile(directory, '/repo/b.ts');
    expect(useUIStore.getState().contextEditorTreeVisible).toBe(false);
  });

  test('closing the empty editor tab itself still closes the file surface', () => {
    useUIStore.getState().openContextSurface(directory, 'file');

    const stateBefore = useUIStore.getState().contextPanelByDirectory[directory];
    const fileTabId = stateBefore?.tabs.find((tab) => tab.mode === 'file')?.id;
    if (!fileTabId) throw new Error('expected a file tab');
    useUIStore.getState().closeContextPanelTab(directory, fileTabId);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.isOpen).toBe(false);
    expect(state?.tabs).toHaveLength(0);
  });

  test('closing an inactive tab keeps the active tab untouched', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextPanelTab(directory, { mode: 'terminal' });

    const state0 = useUIStore.getState().contextPanelByDirectory[directory];
    const fileTab = state0?.tabs.find((tab) => tab.mode === 'file');
    useUIStore.getState().closeContextPanelTab(directory, fileTab?.id as string);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.activeTabId).toBe('terminal');
    expect(state?.isOpen).toBe(true);
  });
});

describe('useUIStore closeContextPanelTabs bulk', () => {
  const directory = '/repo';

  test('closing every tab of the only surface closes the panel', () => {
    useUIStore.getState().openContextBrowser(directory, 'https://a.test');
    useUIStore.getState().openContextBrowser(directory, 'https://b.test');
    useUIStore.getState().openContextBrowser(directory, 'https://c.test');

    const state0 = useUIStore.getState().contextPanelByDirectory[directory];
    const ids = state0?.tabs.map((tab) => tab.id) ?? [];
    useUIStore.getState().closeContextPanelTabs(directory, ids);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.tabs).toHaveLength(0);
    expect(state?.isOpen).toBe(false);
  });

  test('closing all tabs of the active file surface keeps the surface on its empty editor tab', () => {
    useUIStore.getState().openContextPanelTab(directory, { mode: 'terminal' });
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextFile(directory, '/repo/b.ts');
    useUIStore.setState({ contextEditorTreeVisible: false });

    const state0 = useUIStore.getState().contextPanelByDirectory[directory];
    const fileIds = state0?.tabs.filter((tab) => tab.mode === 'file').map((tab) => tab.id) ?? [];
    useUIStore.getState().closeContextPanelTabs(directory, fileIds);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    const activeTab = state?.tabs.find((tab) => tab.id === state.activeTabId);
    expect(state?.isOpen).toBe(true);
    expect(activeTab?.mode).toBe('file');
    expect(activeTab?.targetPath).toBe(null);
    expect(state?.tabs.some((tab) => tab.mode === 'terminal')).toBe(true);
    expect(useUIStore.getState().contextEditorTreeVisible).toBe(false);
  });

  test('closing only inactive-mode tabs leaves the active tab and panel intact', () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextPanelTab(directory, { mode: 'terminal' });

    const state0 = useUIStore.getState().contextPanelByDirectory[directory];
    const fileTab = state0?.tabs.find((tab) => tab.mode === 'file');
    useUIStore.getState().closeContextPanelTabs(directory, [fileTab?.id as string]);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(state?.activeTabId).toBe('terminal');
    expect(state?.isOpen).toBe(true);
  });

  test('closing a subset of the active surface including the active tab keeps a remaining same-mode tab', () => {
    useUIStore.getState().openContextPanelTab(directory, { mode: 'terminal' });
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextFile(directory, '/repo/b.ts');
    useUIStore.getState().openContextFile(directory, '/repo/c.ts');

    const state0 = useUIStore.getState().contextPanelByDirectory[directory];
    const fileTabs = state0?.tabs.filter((tab) => tab.mode === 'file') ?? [];
    const keptFile = fileTabs.find((tab) => tab.targetPath === '/repo/a.ts');
    const closedIds = fileTabs.filter((tab) => tab.id !== keptFile?.id).map((tab) => tab.id);
    expect(state0?.tabs.find((tab) => tab.id === state0.activeTabId)?.targetPath).toBe('/repo/c.ts');

    useUIStore.getState().closeContextPanelTabs(directory, closedIds);

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    const activeTab = state?.tabs.find((tab) => tab.id === state.activeTabId);
    expect(activeTab?.mode).toBe('file');
    expect(activeTab?.targetPath).toBe('/repo/a.ts');
    expect(state?.isOpen).toBe(true);
    expect(state?.tabs.some((tab) => tab.mode === 'terminal')).toBe(true);
  });
});

describe('useUIStore zone sizes', () => {
  const directory = '/repo';

  test('a resize sets one clamped size for the zone, whatever surface it shows', () => {
    const store = useUIStore.getState();
    store.openContextPanelTab(directory, { mode: 'diff' });
    store.setContextZoneSize('right', 700.4);
    store.openContextPanelTab(directory, { mode: 'git' });

    expect(useUIStore.getState().contextZoneSizes).toEqual({ right: 700 });
    store.setContextZoneSize('right', 100);
    store.setContextZoneSize('bottom', 50);
    expect(useUIStore.getState().contextZoneSizes).toEqual({ right: 320, bottom: 160 });
  });

  test('another project or worktree opens the zone at the same size', () => {
    const store = useUIStore.getState();
    store.openContextPanelTab(directory, { mode: 'diff' });
    store.setContextZoneSize('right', 760);
    store.openContextPanelTab('/repo-worktree', { mode: 'git' });

    expect(useUIStore.getState().contextZoneSizes.right).toBe(760);
    expect(useUIStore.getState().contextPanelByDirectory['/repo-worktree']).not.toHaveProperty('sizeByZone');
  });

  test('tree resizing and visibility changes preserve the zone width', () => {
    const store = useUIStore.getState();
    store.setContextZoneSize('right', 800);
    store.openContextFile(directory, '/repo/a.ts');
    store.setContextEditorTreeWidth(260);
    store.toggleContextEditor();
    expect(useUIStore.getState().contextEditorTreeWidth).toBe(260);
    store.setContextEditorTreeWidth(300);
    store.openContextFile(directory, '/repo/b.ts');
    expect(useUIStore.getState().contextEditorTreeWidth).toBe(300);
    const fileIds = useUIStore.getState().contextPanelByDirectory[directory]?.tabs.map((tab) => tab.id) ?? [];
    store.closeContextPanelTabs(directory, fileIds);

    expect(useUIStore.getState().contextEditorTreeWidth).toBe(300);
    expect(useUIStore.getState().contextZoneSizes).toEqual({ right: 800 });
  });

  type SavedZoneView = { isOpen: boolean; expanded: boolean; activeTabId: string | null };
  // What older builds wrote per directory, malformed values included.
  type SavedPanel = {
    isOpen: boolean;
    expanded: boolean;
    touchedAt: number;
    activeTabId: string | null;
    tabs: { id: string; mode: string; dedupeKey: string; touchedAt: number }[];
    zones?: { left: SavedZoneView; bottom: SavedZoneView };
    sizeByZone?: { left?: number; right?: number; bottom?: number | string };
    widthByMode?: { [mode: string]: number };
    heightByMode?: { [mode: string]: number };
  };
  const rehydrate = async (
    panels: Record<string, SavedPanel>,
    extra: { contextEditorTreeWidth?: number } = {},
    version = 24,
  ) => {
    useUIStore.persist.setOptions({
      storage: {
        getItem: () => ({ version, state: { ...extra, contextPanelByDirectory: panels } }),
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
    try {
      useUIStore.setState(useUIStore.getInitialState(), true);
      await useUIStore.persist.rehydrate();
      return useUIStore.getState().contextZoneSizes;
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  };

  test('per-surface sizes saved by older builds become the size of the surface each zone showed', async () => {
    const tab = (id: string, mode: string) => ({ id, mode, dedupeKey: id, touchedAt: 1 });
    const sizes = await rehydrate({ [directory]: {
      isOpen: true,
      expanded: false,
      widthByMode: { git: 500, terminal: 700, diff: 900 },
      heightByMode: { notes: 250, terminal: 400 },
      touchedAt: 1,
      activeTabId: 'git',
      tabs: [tab('git', 'git'), tab('terminal', 'terminal'), tab('notes', 'notes'), tab('diff', 'diff')],
      zones: {
        left: { isOpen: true, expanded: false, activeTabId: 'terminal' },
        bottom: { isOpen: false, expanded: false, activeTabId: 'notes' },
      },
    } });

    expect(sizes).toEqual({ left: 700, right: 500, bottom: 250 });
    const panel = useUIStore.getState().contextPanelByDirectory[directory];
    expect(panel).not.toHaveProperty('widthByMode');
    expect(panel).not.toHaveProperty('heightByMode');
    expect(panel).not.toHaveProperty('sizeByZone');
  });

  test('zone sizes load as saved and win over per-surface sizes', async () => {
    const sizes = await rehydrate({ [directory]: {
      isOpen: true,
      expanded: false,
      sizeByZone: { right: 610, bottom: 'tall', left: 5 },
      widthByMode: { git: 500 },
      touchedAt: 1,
      activeTabId: 'git',
      tabs: [{ id: 'git', mode: 'git', dedupeKey: 'git', touchedAt: 1 }],
    } }, {}, 25);

    expect(sizes).toEqual({ right: 610, left: 320 });
  });

  test('the folder worked in last gives the sizes every folder shares', async () => {
    const panel = (touchedAt: number, sizeByZone: SavedPanel['sizeByZone']): SavedPanel => ({
      isOpen: true, expanded: false, touchedAt, activeTabId: null, tabs: [], sizeByZone,
    });
    const sizes = await rehydrate({
      '/old': panel(1, { right: 500 }),
      '/latest': panel(3, { right: 900 }),
      '/untouched': panel(5, {}),
    }, {}, 25);

    expect(sizes).toEqual({ right: 900 });
  });

  test('restores the shared tree width and ignores obsolete tree-only panel widths', async () => {
    const sizes = await rehydrate({ [directory]: {
      isOpen: true,
      expanded: false,
      widthByMode: { 'file-tree': 400, file: 800 },
      touchedAt: 1,
      activeTabId: null,
      tabs: [],
    } }, { contextEditorTreeWidth: 260 });

    expect(useUIStore.getState().contextEditorTreeWidth).toBe(260);
    expect(sizes).toEqual({});
  });

  test('the old default tree width moves to the new one; a width the user set stays', async () => {
    await rehydrate({}, { contextEditorTreeWidth: 240 }, 28);
    expect(useUIStore.getState().contextEditorTreeWidth).toBe(DEFAULT_CONTEXT_EDITOR_TREE_WIDTH);
    await rehydrate({}, { contextEditorTreeWidth: 260 }, 28);
    expect(useUIStore.getState().contextEditorTreeWidth).toBe(260);
    await rehydrate({}, { contextEditorTreeWidth: 240 }, 29);
    expect(useUIStore.getState().contextEditorTreeWidth).toBe(240);
  });
});

describe('useUIStore contextRailOrder', () => {
  test('setContextRailOrder drops empty and duplicate ids', () => {
    useUIStore.getState().setContextRailOrder(['diff', 'diff', '', 'editor']);
    expect(useUIStore.getState().contextRailOrder).toEqual(['diff', 'editor']);
  });

  test('sortContextSurfaces applies persisted order and appends missing surfaces', () => {
    const ordered = sortContextSurfaces(['browser', 'unknown-id', 'git']);
    const ids = ordered.map((surface) => surface.id);

    // The saved order places each group where its first surface stands, and
    // the group's other surfaces follow it: Browser brings the tools.
    expect(ids.slice(0, 4)).toEqual(['browser', 'editor', 'terminal', 'git']);
    // Assert against the registry itself so this test cannot go stale when a
    // surface is added or removed.
    expect(new Set(ids)).toEqual(new Set(CONTEXT_SURFACES.map((surface) => surface.id)));
    expect(ids).toHaveLength(CONTEXT_SURFACES.length);
  });
});

describe('context panel tab limits', () => {
  test('a surface filling up never evicts another surface tab', () => {
    const directory = '/repo';
    useUIStore.getState().openContextDiff(directory, 'src/app.ts');

    for (let index = 0; index < 20; index += 1) {
      useUIStore.getState().openContextPreview(directory, `http://localhost:${3000 + index}/`);
    }

    const tabs = useUIStore.getState().contextPanelByDirectory[directory]?.tabs ?? [];
    // The unified git/changes tab is not on screen while browsing, so losing it would be a
    // disappearance the user never saw happen.
    expect(tabs.some((tab) => tab.mode === 'git')).toBe(true);
    expect(tabs.filter((tab) => tab.mode === 'browser').length).toBeLessThan(20);
  });

  test('keeps the tab that was just opened', () => {
    const directory = '/repo';
    for (let index = 0; index < 20; index += 1) {
      useUIStore.getState().openContextPreview(directory, `http://localhost:${3000 + index}/`);
    }

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    const tabs = state?.tabs ?? [];
    expect(tabs.some((tab) => tab.id === state?.activeTabId)).toBe(true);
    expect(tabs.some((tab) => tab.targetPath === 'http://localhost:3019/')).toBe(true);
  });
});

describe('useUIStore openAgentBrowserTab', () => {
  const directory = '/agent-repo';

  test('opens a new background tab even when one already shows the address, and returns its id', () => {
    useUIStore.getState().openContextBrowser(directory, 'https://a.test');
    const shownId = useUIStore.getState().contextPanelByDirectory[directory]?.activeTabId;

    const agentId = useUIStore.getState().openAgentBrowserTab(directory, 'https://a.test', 'ses_1');

    const state = useUIStore.getState().contextPanelByDirectory[directory];
    expect(agentId).not.toBeNull();
    expect(agentId).not.toBe(shownId);
    expect(state?.tabs.find((tab) => tab.id === agentId)?.targetPath).toBe('https://a.test');
    expect(state?.activeTabId).toBe(shownId);
  });

  test("records the session that opened the tab and keeps it through the persisted state's sanitizer", () => {
    useUIStore.getState().openContextBrowser(directory, 'https://mine.test');
    const agentId = useUIStore.getState().openAgentBrowserTab(directory, 'https://a.test', 'ses_1');
    const popupId = useUIStore.getState().openAgentBrowserTab(directory, 'https://report.test', 'ses_1', { usesUserLogins: true });
    // Any later open re-reads the tabs through the sanitizer rehydration uses.
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });

    const tabs = useUIStore.getState().contextPanelByDirectory[directory]?.tabs ?? [];
    expect(tabs.find((tab) => tab.id === agentId)?.ownerSessionId).toBe('ses_1');
    expect(tabs.find((tab) => tab.id === agentId)?.usesUserLogins).toBe(false);
    expect(tabs.find((tab) => tab.id === popupId)?.usesUserLogins).toBe(true);
    expect(tabs.find((tab) => tab.targetPath === 'https://mine.test')?.ownerSessionId).toBeNull();
  });

  test('reads a browser tab saved before tabs had owners as the user\'s own', () => {
    const persisted = {
      contextPanelByDirectory: {
        [directory]: {
          isOpen: false,
          expanded: false,
          touchedAt: 1,
          activeTabId: null,
          tabs: [{ id: 'browser:browser:agent:1-1', mode: 'browser', targetPath: 'https://old.test', dedupeKey: 'browser:agent:1-1', touchedAt: 1 }],
        },
      },
    };
    // SAFETY: the object mirrors an older persisted context-panel shape;
    // setState bypasses the persist middleware's typing, not its migration.
    useUIStore.setState(persisted as never);
    useUIStore.getState().openContextPanelTab(directory, { mode: 'diff' });

    const tabs = useUIStore.getState().contextPanelByDirectory[directory]?.tabs ?? [];
    expect(tabs.find((tab) => tab.mode === 'browser')?.ownerSessionId).toBeNull();
  });
});

describe('useUIStore closeContextFile (the editor\'s Cmd/Ctrl+W)', () => {
  const panel = () => useUIStore.getState().contextPanelByDirectory['/repo'];
  const activeTab = () => panel().tabs.find((tab) => tab.id === panel().activeTabId);
  const editorOpenPaths = () => useFilesViewTabsStore.getState().byRoot['/repo']?.openPaths ?? [];

  beforeEach(() => {
    useFilesViewTabsStore.setState({ byRoot: {} });
  });

  test('closes the active file\'s tab and activates the next file, as the close button does', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/a.ts');
    store.openContextFile('/repo', '/repo/b.ts');
    useFilesViewTabsStore.getState().addOpenPath('/repo', '/repo/a.ts');
    useFilesViewTabsStore.getState().addOpenPath('/repo', '/repo/b.ts');

    store.closeContextFile('/repo', '/repo/b.ts');

    expect(panel().tabs.map((tab) => tab.targetPath)).toEqual(['/repo/a.ts']);
    expect(activeTab()?.targetPath).toBe('/repo/a.ts');
    expect(panel().isOpen).toBe(true);
    expect(editorOpenPaths()).toEqual(['/repo/a.ts']);
  });

  test('closing the last file leaves the file surface on its tree, panel open', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/a.ts');

    store.closeContextFile('/repo', '/repo/a.ts');

    expect(panel().tabs.some((tab) => tab.targetPath === '/repo/a.ts')).toBe(false);
    expect(activeTab()?.mode).toBe('file');
    expect(activeTab()?.targetPath ?? null).toBe(null);
    expect(panel().isOpen).toBe(true);
  });

  test('a path with no tab leaves the tabs alone and still leaves the editor\'s open files', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/a.ts');
    useFilesViewTabsStore.getState().addOpenPath('/repo', '/repo/stray.ts');
    const before = panel().tabs;

    store.closeContextFile('/repo', '/repo/stray.ts');

    expect(panel().tabs).toBe(before);
    expect(editorOpenPaths()).not.toContain('/repo/stray.ts');
  });
});

describe('useUIStore workspace zones', () => {
  beforeEach(() => {
    useUIStore.setState({ contextSurfaceZones: {} });
  });

  const panel = (directory = '/repo') => useUIStore.getState().contextPanelByDirectory[directory];

  test('with nothing moved every surface opens in the right zone, as before zones', () => {
    const store = useUIStore.getState();
    store.openContextSurface('/repo', 'git');

    expect(panel()?.isOpen).toBe(true);
    expect(panel()?.activeTabId).toBe('git');
    expect(panel()?.zones.left.isOpen).toBe(false);
    expect(panel()?.zones.bottom.isOpen).toBe(false);
  });

  test('a moved surface opens in its zone and toggles there, beside the right zone', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('terminal', 'bottom');
    store.openContextSurface('/repo', 'git');
    store.openContextSurface('/repo', 'terminal');

    expect(panel()?.isOpen).toBe(true);
    expect(panel()?.activeTabId).toBe('git');
    expect(panel()?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'terminal' });

    store.openContextSurface('/repo', 'terminal');
    expect(panel()?.zones.bottom.isOpen).toBe(false);
    expect(panel()?.isOpen).toBe(true);
  });

  test('moving the surface on screen carries it to the new zone in every project', () => {
    const store = useUIStore.getState();
    store.openContextSurface('/a', 'git');
    store.openContextSurface('/b', 'git');
    store.moveContextSurfaceToZone('git', 'left');

    for (const directory of ['/a', '/b']) {
      expect(panel(directory)?.isOpen).toBe(false);
      expect(panel(directory)?.zones.left).toMatchObject({ isOpen: true, activeTabId: 'git' });
    }
    expect(useUIStore.getState().contextSurfaceZones).toEqual({ git: 'left' });

    store.moveContextSurfaceToZone('git', 'right');
    expect(useUIStore.getState().contextSurfaceZones).toEqual({});
    expect(panel('/a')?.isOpen).toBe(true);
    expect(panel('/a')?.zones.left.isOpen).toBe(false);
  });

  test('with the rail at the bottom, a surface nobody moved opens under the chat', () => {
    const store = useUIStore.getState();
    store.setContextRailDock('bottom');
    store.openContextSurface('/repo', 'git');

    expect(panel()?.isOpen).toBe(false);
    expect(panel()?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'git' });

    store.openContextSurface('/repo', 'git');
    expect(panel()?.zones.bottom.isOpen).toBe(false);
  });

  test('moving the rail takes the surface on screen along and leaves a hand-placed one where it is', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('terminal', 'left');
    store.openContextSurface('/repo', 'git');
    store.openContextSurface('/repo', 'terminal');

    store.setContextRailDock('bottom');
    expect(panel()?.isOpen).toBe(false);
    expect(panel()?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'git' });
    expect(panel()?.zones.left).toMatchObject({ isOpen: true, activeTabId: 'terminal' });

    store.setContextRailDock('right');
    expect(panel()).toMatchObject({ isOpen: true, activeTabId: 'git' });
    expect(panel()?.zones.bottom.isOpen).toBe(false);
    expect(panel()?.zones.left).toMatchObject({ isOpen: true, activeTabId: 'terminal' });
    expect(useUIStore.getState().contextSurfaceZones).toEqual({ terminal: 'left' });
  });

  test('a surface placed under the chat by hand stays there when the rail goes to the bottom and back', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('terminal', 'bottom');
    store.openContextSurface('/repo', 'terminal');

    store.setContextRailDock('bottom');
    store.setContextRailDock('right');

    expect(useUIStore.getState().contextSurfaceZones).toEqual({ terminal: 'bottom' });
    expect(panel()?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'terminal' });
  });

  test('with the rail at the bottom a surface can be moved to the right, and back under the rail', () => {
    const store = useUIStore.getState();
    store.setContextRailDock('bottom');
    store.openContextSurface('/repo', 'git');

    store.moveContextSurfaceToZone('git', 'right');
    expect(panel()).toMatchObject({ isOpen: true, activeTabId: 'git' });
    expect(useUIStore.getState().contextSurfaceZones).toEqual({ '*': 'bottom', git: 'right' });

    store.moveContextSurfaceToZone('git', 'bottom');
    expect(panel()?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'git' });
    expect(useUIStore.getState().contextSurfaceZones).toEqual({ '*': 'bottom' });
  });

  test('the panel toggle opens and closes the zone at the rail', () => {
    const store = useUIStore.getState();
    store.setContextRailDock('bottom');

    store.toggleContextPanel('/repo');
    expect(panel()?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'git' });

    store.toggleContextPanel('/repo');
    expect(panel()?.zones.bottom.isOpen).toBe(false);
    expect(panel()?.isOpen).toBe(false);
  });

  test('a background open fills its zone without opening it', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('browser', 'left');
    store.openContextPanelTab('/repo', { mode: 'browser', dedupeKey: 'http://x' }, { reveal: false });

    expect(panel()?.zones.left.isOpen).toBe(false);
    expect(panel()?.zones.left.activeTabId).toBe('browser:http://x');
    expect(panel()?.isOpen).toBe(false);
  });

  test('closing the last tab of a zone closes that zone only', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('terminal', 'bottom');
    store.openContextSurface('/repo', 'git');
    store.openContextSurface('/repo', 'terminal');
    store.closeContextPanelTab('/repo', 'terminal');

    expect(panel()?.zones.bottom.isOpen).toBe(false);
    expect(panel()?.isOpen).toBe(true);
    expect(panel()?.activeTabId).toBe('git');
  });

  test('closing the last file in a moved zone falls back to the file tree there', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('file', 'left');
    store.openContextFile('/repo', '/repo/a.ts');
    const fileTab = panel()?.tabs.find((tab) => tab.targetPath === '/repo/a.ts');
    store.closeContextPanelTab('/repo', fileTab?.id ?? '');

    const placeholder = panel()?.tabs.find((tab) => tab.mode === 'file');
    expect(placeholder?.targetPath).toBeNull();
    expect(panel()?.zones.left).toMatchObject({ isOpen: true, activeTabId: placeholder?.id });
  });

  test('one zone is expanded at a time', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('terminal', 'bottom');
    store.openContextSurface('/repo', 'git');
    store.openContextSurface('/repo', 'terminal');
    store.toggleContextPanelExpanded('/repo');
    store.toggleContextPanelExpanded('/repo', 'bottom');

    expect(useUIStore.getState().expandedContextZone).toBe('bottom');
  });

  test('a file opened expanded spreads the zone that shows files, and a second one keeps it spread', () => {
    const store = useUIStore.getState();
    store.openContextFile('/repo', '/repo/a.png', { expanded: true });
    expect(panel()?.isOpen).toBe(true);
    expect(useUIStore.getState().expandedContextZone).toBe('right');

    store.moveContextSurfaceToZone('file', 'left');
    store.openContextFile('/repo', '/repo/b.png', { expanded: true });
    store.openContextFile('/repo', '/repo/c.png', { expanded: true });
    expect(panel()?.zones.left.isOpen).toBe(true);
    expect(useUIStore.getState().expandedContextZone).toBe('left');
  });

  test('a restart keeps panel visibility and sizes but releases expansion and its sidebar fold', async () => {
    const store = useUIStore.getState();
    store.openContextSurface('/repo', 'browser');
    store.toggleContextPanelExpanded('/repo');
    store.setSidebarOpen(false);
    store.setSidebarFoldedForExpandedZone(true);
    store.setContextZoneSize('right', 740);
    store.setContextZoneExpandedChatSize('right', 360);
    const saved = originalPersistOptions.partialize?.(useUIStore.getState());
    useUIStore.persist.setOptions({ storage: {
      getItem: () => ({ version: originalPersistOptions.version, state: saved }),
      setItem: () => undefined,
      removeItem: () => undefined,
    } });
    try {
      useUIStore.setState(useUIStore.getInitialState(), true);
      await useUIStore.persist.rehydrate();
      expect(useUIStore.getState()).toMatchObject({
        expandedContextZone: null, isSidebarOpen: true, sidebarFoldedForExpandedZone: false,
        contextZoneSizes: { right: 740 }, contextZoneExpandedChatSizes: { right: 360 },
      });
      expect(panel()?.isOpen).toBe(true);
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });

  test('state saved before zones loads with every surface on the right', async () => {
    useUIStore.persist.setOptions({ storage: {
      getItem: () => ({
        version: 23,
        state: {
          contextPanelByDirectory: {
            '/repo': {
              isOpen: true,
              expanded: false,
              widthByMode: {},
              touchedAt: 1,
              activeTabId: 'git',
              tabs: [{ id: 'git', mode: 'git', dedupeKey: 'git', touchedAt: 1 }],
            },
          },
        },
      }),
      setItem: () => undefined,
      removeItem: () => undefined,
    } });

    try {
      useUIStore.setState(useUIStore.getInitialState(), true);
      await useUIStore.persist.rehydrate();

      expect(useUIStore.getState().contextSurfaceZones).toEqual({});
      expect(panel()).toMatchObject({ isOpen: true, activeTabId: 'git' });
      expect(panel()?.zones.left.isOpen).toBe(false);
      expect(panel()?.zones.bottom.isOpen).toBe(false);
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });
});

describe('useUIStore context zone return stack', () => {
  const directory = '/repo';
  const panel = () => useUIStore.getState().contextPanelByDirectory[directory];
  const activeTab = () => {
    const state = panel();
    return state?.tabs.find((tab) => tab.id === state.activeTabId) ?? null;
  };

  beforeEach(() => {
    useUIStore.setState({ contextSurfaceZones: {} });
  });

  test('closing a panel opened from another panel unwinds the return stack until the zone closes', () => {
    const store = useUIStore.getState();
    store.openContextSurface(directory, 'git');
    store.openContextPanelTab(directory, { mode: 'pr' });
    store.openContextFile(directory, '/repo/src/app.ts');

    expect(activeTab()?.mode).toBe('file');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(panel()?.isOpen).toBe(true);
    expect(activeTab()?.mode).toBe('pr');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(panel()?.isOpen).toBe(true);
    expect(activeTab()?.mode).toBe('git');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(panel()?.isOpen).toBe(false);
  });

  test('an explicit rail switch clears the stack and clicking the active rail icon closes immediately', () => {
    const store = useUIStore.getState();
    store.openContextSurface(directory, 'git');
    store.openContextDiff(directory, 'src/app.ts');
    store.openContextSurface(directory, 'notes');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(panel()?.isOpen).toBe(false);

    store.openContextSurface(directory, 'git');
    store.openContextDiff(directory, 'src/app.ts');
    store.openContextSurface(directory, 'diff');
    expect(panel()?.isOpen).toBe(false);
    expect(useUIStore.getState().contextZoneReturnStack).toEqual({});
  });

  test('switching tabs within the same surface keeps the return target', () => {
    const store = useUIStore.getState();
    store.openContextSurface(directory, 'git');
    store.openContextFile(directory, '/repo/a.ts');
    store.openContextFile(directory, '/repo/b.ts');
    const firstFileTab = panel()?.tabs.find((tab) => tab.targetPath === '/repo/a.ts');
    if (!firstFileTab) throw new Error('expected first file tab');

    store.setActiveContextPanelTab(directory, firstFileTab.id);
    store.closeContextZone(directory, 'right', { returnToPrevious: true });

    expect(panel()?.isOpen).toBe(true);
    expect(activeTab()?.mode).toBe('git');
  });

  test('jumping back to an earlier mode avoids return loops', () => {
    const store = useUIStore.getState();
    store.openContextSurface(directory, 'git');
    store.openContextPanelTab(directory, { mode: 'pr' });
    store.openContextFile(directory, '/repo/src/app.ts');
    store.openContextPanelTab(directory, { mode: 'pr' });

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(activeTab()?.mode).toBe('file');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(activeTab()?.mode).toBe('git');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(panel()?.isOpen).toBe(false);
  });

  test('moving the previous surface to another zone skips it when closing the current panel', () => {
    const store = useUIStore.getState();
    store.openContextSurface(directory, 'git');
    store.openContextDiff(directory, 'src/app.ts');
    store.moveContextSurfaceToZone('git', 'left');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(panel()?.isOpen).toBe(false);
  });

  test('plain closeContextZone closes immediately and clears the return stack', () => {
    const store = useUIStore.getState();
    store.openContextSurface(directory, 'git');
    store.openContextDiff(directory, 'src/app.ts');

    store.closeContextZone(directory, 'right');
    expect(panel()?.isOpen).toBe(false);
    expect(useUIStore.getState().contextZoneReturnStack).toEqual({});
  });

  test('opening a panel in another zone does not push onto the first zone stack', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('diff', 'left');
    store.openContextSurface(directory, 'git');
    store.openContextDiff(directory, 'src/app.ts');

    store.closeContextZone(directory, 'left', { returnToPrevious: true });
    expect(panel()?.zones.left.isOpen).toBe(false);
    expect(panel()?.isOpen).toBe(true);
    expect(activeTab()?.mode).toBe('git');
  });

  test('moving a visible surface into another zone clears the destination return stack', () => {
    const store = useUIStore.getState();
    store.moveContextSurfaceToZone('notes', 'left');
    store.openContextSurface(directory, 'git');
    store.openContextDiff(directory, 'src/app.ts');
    store.openContextSurface(directory, 'notes');

    store.moveContextSurfaceToZone('notes', 'right');
    expect(activeTab()?.mode).toBe('notes');

    store.closeContextZone(directory, 'right', { returnToPrevious: true });
    expect(panel()?.isOpen).toBe(false);
  });

  test('eligibleTabIds skips hidden tabs when closing a panel', () => {
    const store = useUIStore.getState();
    store.openContextSurface(directory, 'git');
    store.openContextDiff(directory, 'src/app.ts');
    const diffTabId = panel()?.activeTabId;
    if (!diffTabId) throw new Error('expected diff tab');

    store.closeContextZone(directory, 'right', {
      returnToPrevious: true,
      eligibleTabIds: new Set([diffTabId]),
    });
    expect(panel()?.isOpen).toBe(false);
  });

  test('evicting old directory panels prunes their return stacks', () => {
    const store = useUIStore.getState();
    store.openContextSurface('/dir-0', 'git');
    store.openContextFile('/dir-0', '/dir-0/src/app.ts');
    const dir0 = useUIStore.getState().contextPanelByDirectory['/dir-0'];
    useUIStore.setState({
      contextPanelByDirectory: {
        ...useUIStore.getState().contextPanelByDirectory,
        '/dir-0': { ...dir0, touchedAt: 1 },
      },
    });
    expect(useUIStore.getState().contextZoneReturnStack['/dir-0']).toBeDefined();

    for (let index = 1; index <= 20; index += 1) {
      store.openContextSurface(`/dir-${index}`, 'git');
    }

    expect(useUIStore.getState().contextPanelByDirectory['/dir-0']).toBeUndefined();
    expect(useUIStore.getState().contextZoneReturnStack['/dir-0']).toBeUndefined();
  });
});
