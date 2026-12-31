import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { toast } from 'sonner';
import type { Session } from '@/lib/opencode/model';
import type { LinkedIssue } from '@/lib/linkedIssues';
import { useUIStore } from '@/stores/useUIStore';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';
import * as sessionActions from '@/sync/session-actions';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { Part } from '@/lib/opencode/model';
import { useAgentMemoryStore } from '@/stores/useAgentMemoryStore';
import { resetSessionKnowledge } from '@/stores/useSessionKnowledgeStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGuestsStore } from '@/lib/guests/store';
import { useGuestItemStore } from '@/lib/guests/item-store';
import { connectMobileWorkspaceOpener, type MobileWorkspaceTab } from '@/lib/mobileWorkspaceTabs';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import { WORK_STATUS_SECTION_IDS } from './sections';

let outsideRepository: string | null = null;
mock.module('@/components/sourceBoard/useOutsideRepository', () => ({ useOutsideRepository: () => outsideRepository }));

let WorkStatusContextSection: typeof import('./WorkStatusContextSection').WorkStatusContextSection;

const directory = '/unlink-test';
const sessionId = 'session-unlink';
const githubIssue: LinkedIssue = {
  id: 'acme/app#12', number: 12, title: 'Rail badge count', url: 'https://github.com/acme/app/issues/12',
  kind: 'issue', author: 'someone', linkedAt: 1,
};
const linearIssue: LinkedIssue = {
  id: 'linear:ENG-7', kind: 'tracker', provider: 'linear', identifier: 'ENG-7', title: 'Broken login', url: 'https://linear.app/acme/issue/ENG-7',
  linkedAt: 2,
};
const sessionWith = (linked: LinkedIssue[]): Session => ({
  id: sessionId, projectID: 'project', directory, title: 'Unlink', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: { openchamber: { linked_issues: linked } },
});

describe('agent-linked threads in the context section', () => {
  let win: Window;
  let root: Root;
  let container: HTMLElement;
  let restoreGlobals: () => void;
  let fetchSpy: ReturnType<typeof spyOn>;
  const sdk = OpenCode.make({ baseUrl: 'http://unlink.test', fetch: () => new Promise<Response>(() => undefined) });
  const render = async (apis: RuntimeAPIs | null = null) => {
    await act(async () => root.render(
      <I18nProvider>
        <RuntimeAPIContext.Provider value={apis}>
          <SyncProvider sdk={sdk} directory={directory}>
            <WorkStatusContextSection sessionId={sessionId} directory={directory} />
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </I18nProvider>,
    ));
  };
  const publish = async (linked: LinkedIssue[]) => {
    const store = getSyncChildStores().getChild(directory);
    if (!store) throw new Error('Expected directory store');
    await act(async () => store.setState({ session: [sessionWith(linked)] }));
  };
  // The skills list answered for a `/api/config/skills` request URL.
  let memories: string[] = [];
  let deleteGate: Promise<void> = Promise.resolve();
  let skillsFor = (_url: string): Array<{ name: string; path: string; scope: string; source: string }> => [];
  const unlinkButtons = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-label="Remove link"]'));

  beforeEach(async () => {
    win = new Window({ url: 'http://localhost', settings: { disableIframePageLoading: true } });
    const values = {
      window: win, document: win.document, navigator: win.navigator,
      Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement,
      HTMLButtonElement: win.HTMLButtonElement, HTMLIFrameElement: win.HTMLIFrameElement,
      localStorage: win.localStorage, getComputedStyle: win.getComputedStyle.bind(win),
      ResizeObserver: win.ResizeObserver, MutationObserver: win.MutationObserver, customElements: win.customElements,
      requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    restoreGlobals = () => {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    };
    skillsFor = () => [];
    memories = [];
    resetSessionKnowledge();
    useAgentMemoryStore.getState().reset();
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const target = String(input instanceof Request ? input.url : input);
      if (target.includes('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
      if (target.includes('/session-knowledge/summary')) return Response.json({ notes: [], plans: [], memory: { global: memories.length, project: 0 } });
      if (target.includes('/agent-memory/')) {
        if ((input instanceof Request ? input.method : init?.method) === 'DELETE') {
          await deleteGate;
          memories = memories.filter((id) => !target.includes(`/agent-memory/${id}?`));
          return Response.json({ ok: true });
        }
        return Response.json({ global: memories.map((id) => ({ id, title: id, body: id })), project: [] });
      }
      if (target.includes('/config/skills')) return Response.json({ skills: skillsFor(target) });
      if (target.includes('/frame-grant')) return Response.json({ grant: 'grant-test', expiresAt: Date.now() + 60_000 });
      if (target.includes('/auth/url-token')) return Response.json({ token: 'scoped-test', expiresAt: Date.now() + 60_000 });
      return Response.json({ data: [], cursor: {} });
    });
    ({ WorkStatusContextSection } = await import('./WorkStatusContextSection'));
    useUIStore.setState({ workStatusExpandedSections: { 'context-sources': true } });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await render();
    await publish([githubIssue, linearIssue]);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    fetchSpy.mockRestore();
    await win.happyDOM.close();
    restoreGlobals();
  });

  test('offers a remove control on every linked row that unlinks the thread', async () => {
    expect(container.textContent).toContain('Rail badge count');
    expect(container.textContent).toContain('Broken login');
    const buttons = unlinkButtons();
    expect(buttons.length).toBe(2);

    const unlink = spyOn(sessionActions, 'setLinkedIssue').mockResolvedValue(sessionWith([]));
    await act(async () => { buttons[0].click(); });
    expect(unlink.mock.calls.length).toBe(1);
    expect(unlink.mock.calls[0]?.[0]).toBe(sessionId);
    expect(unlink.mock.calls[0]?.[1]).toBe(directory);
    expect(unlink.mock.calls[0]?.[2]).toMatchObject({ id: 'acme/app#12' });
    expect(unlink.mock.calls[0]?.[3]).toBe(false);
    unlink.mockRestore();
  });

  test('counts a memory added or deleted while the panel is open, inside the minute an answer is reused for', async () => {
    const memoryCount = () => [...container.querySelectorAll('div')]
      .map((element) => element.textContent?.trim().match(/^(\d+) memor(?:y|ies)\b/)?.[1]).find(Boolean) ?? null;
    const settle = async () => { for (let round = 0; round < 20; round += 1) await act(async () => { await Promise.resolve(); }); };
    const memory = useAgentMemoryStore.getState();
    memories = ['mem_1'];
    await act(async () => memory.load(null));
    memories = ['mem_1', 'mem_2'];
    await act(async () => memory.load(null));
    await settle();
    expect(memoryCount()).toBe('2');

    // The list drops the entry before the server has; the count read then must not stick.
    let release = () => {};
    deleteGate = new Promise((resolve) => { release = resolve; });
    let deleting: Promise<boolean> | undefined;
    await act(async () => { deleting = memory.deleteEntry('global', 'mem_2'); });
    await settle();
    release();
    await act(async () => { await deleting; });
    await settle();
    expect(memoryCount()).toBe('1');
  });

  test('names the repository of a link outside the project after its number', async () => {
    await render();
    outsideRepository = 'dotnet/runtime';
    await publish([githubIssue]);
    expect(container.textContent).toContain('#12 · dotnet/runtime · Rail badge count');
    outsideRepository = null;
  });

  test('reports a failed unlink instead of silently keeping the link', async () => {
    const unlink = spyOn(sessionActions, 'setLinkedIssue').mockRejectedValue(new Error('metadata request failed'));
    const reported = spyOn(toast, 'error');
    await act(async () => { unlinkButtons()[0]?.click(); });
    expect(unlink.mock.calls.length).toBe(1);
    expect(reported.mock.calls.length).toBe(1);
    expect(reported.mock.calls[0]?.[0]).toBe('Could not remove the link');
    reported.mockRestore();
    unlink.mockRestore();
  });

  test('counts only runtime skills allowed in the session directory', async () => {
    const store = getSyncChildStores().getChild(directory);
    if (!store) throw new Error('Expected directory store');
    const original = useSkillsStore.getState();
    try {
      await act(async () => {
        useSkillsStore.setState({
          modelSkillIdsByDirectory: { [directory]: ['demo', 'tools:a', 'tools:b', 'off'], '/other': ['other'] },
          policiesByDirectory: { [directory]: [{ resource: 'skill:off', effect: 'deny', path: null }] },
        });
        store.setState({ session: [{ ...sessionWith([]), permissions: [
          { action: 'skill', resource: 'tools:*', effect: 'deny' },
          { action: 'skill', resource: 'tools:b', effect: 'ask' },
          { action: 'skill', resource: 'DEMO', effect: 'deny' },
        ] }] });
      });
      expect(container.textContent).toContain('2 skills');
      await act(async () => { useSkillsStore.setState({ skillRulesIgnoreCase: true }); });
      expect(container.textContent).toContain('1 skill');
      await publish([]);
      expect(container.textContent).toContain('3 skills');
      await act(async () => { useSkillsStore.setState({ modelSkillIdsByDirectory: { [directory]: [] } }); });
      expect(container.textContent).not.toContain('skills');
    } finally {
      await act(async () => { useSkillsStore.setState(original); });
    }
  });

  test('lists the skills the session loaded and opens each where it lives', async () => {
    const skillCall = (callID: string, id: string, skillDirectory: string): Part => ({
      id: callID, sessionID: sessionId, messageID: 'msg_a', type: 'tool', callID, tool: 'skill',
      state: { status: 'completed', input: { id }, output: '', metadata: { name: id, directory: skillDirectory }, time: { start: 1, end: 2 } },
    });
    const editor = { openFile: async (_path: string) => undefined, openDiff: async () => undefined };
    const openFile = spyOn(editor, 'openFile');
    const { createWebAPIs } = await import('../../../../browser/src/api/index');
    await render({ ...createWebAPIs(), editor });
    const store = getSyncChildStores().getChild(directory);
    if (!store) throw new Error('Expected directory store');
    await act(async () => store.setState({
      message: { [sessionId]: [{ id: 'msg_a', sessionID: sessionId, role: 'assistant', time: { created: 1 }, agent: 'build', providerID: 'p', modelID: 'm' }] },
      part: { msg_a: [skillCall('c1', 'demo', '/repo/.opencode/skills/demo'), skillCall('c2', 'opencode', 'skill://opencode')] },
    }));
    const row = (name: string) => container.querySelector<HTMLElement>(`[aria-label="Open skill ${name}"]`);
    expect(row('demo')).not.toBeNull();
    expect(row('opencode')).not.toBeNull();

    // VS Code opens a skill file in an editor tab.
    await act(async () => { row('demo')?.click(); });
    expect(openFile.mock.calls).toEqual([['/repo/.opencode/skills/demo/SKILL.md']]);

    // A built-in has no file: Settings opens on it.
    await act(async () => { row('opencode')?.click(); });
    expect(openFile.mock.calls.length).toBe(1);
    expect(useUIStore.getState()).toMatchObject({ isSettingsDialogOpen: true, settingsPage: 'skills.installed' });
    expect(useSkillsStore.getState().selectedSkillName).toBe('opencode');
  });

  test('opens the copy of a skill in the directory the session runs in', async () => {
    // The session runs in a worktree of the active project; each has its own copy.
    const projectRoot = '/project-root';
    const originalProjects = useProjectsStore.getState();
    useProjectsStore.setState({ projects: [{ id: 'root', path: projectRoot }], activeProjectId: 'root' });
    const skillAt = (root: string) => ({ name: 'notes', path: `${root}/.opencode/skills/notes/SKILL.md`, scope: 'project', source: 'opencode' });
    skillsFor = (url) => [skillAt(url.includes(encodeURIComponent(directory)) ? directory : projectRoot)];
    const editor = { openFile: async (_path: string) => undefined, openDiff: async () => undefined };
    const openFile = spyOn(editor, 'openFile');
    const { createWebAPIs } = await import('../../../../browser/src/api/index');
    await render({ ...createWebAPIs(), editor });
    const store = getSyncChildStores().getChild(directory);
    if (!store) throw new Error('Expected directory store');
    // Attached in the composer: the message names the skill but no folder.
    await act(async () => store.setState({
      message: { [sessionId]: [{ id: 'msg_u', sessionID: sessionId, role: 'user', time: { created: 1 }, skills: [{ id: 'notes', name: 'notes' }] }] },
    }));
    await act(async () => { await useSkillsStore.getState().loadSkills(directory); });

    await act(async () => { container.querySelector<HTMLElement>('[aria-label="Open skill notes"]')?.click(); });
    expect(openFile.mock.calls).toEqual([[`${directory}/.opencode/skills/notes/SKILL.md`]]);
    useProjectsStore.setState(originalProjects, true);
  });

  test('on the phone Work status opened before the folder is known fills in once it is', async () => {
    const originalDirectory = useDirectoryStore.getState();
    const originalSessionUI = useSessionUIStore.getState();
    useDirectoryStore.setState({ currentDirectory: '' });
    useSessionUIStore.setState({ currentSessionId: 'session-unplaced' });
    const { MobileStatusPane } = await import('@/apps/MobileStatusPane');
    const { ErrorBoundary } = await import('@/components/ui/ErrorBoundary');
    const { createWebAPIs } = await import('../../../../browser/src/api/index');
    const apis = createWebAPIs();
    const renderPane = (syncDirectory: string) => act(async () => root.render(
      <I18nProvider>
        <RuntimeAPIContext.Provider value={apis}>
          <SyncProvider sdk={sdk} directory={syncDirectory}>
            <ErrorBoundary>
              <MobileStatusPane visible onLeave={() => undefined} sectionsDialogOpen={false} onSectionsDialogOpenChange={() => undefined} />
            </ErrorBoundary>
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </I18nProvider>,
    ));
    try {
      await renderPane('');
      expect(container.querySelector('[data-theme-part="work-status"]')).not.toBeNull();
      expect(container.querySelector('[data-work-status-section]')).toBeNull();

      await act(async () => useDirectoryStore.setState({ currentDirectory: directory }));
      await renderPane(directory);
      const store = getSyncChildStores().getChild(directory);
      await act(async () => store?.setState({ session: [{ ...sessionWith([linearIssue]), id: 'session-unplaced' }] }));
      expect(container.querySelector('[data-theme-part="work-status"]')?.textContent).toContain('Broken login');
    } finally {
      await act(async () => root.render(null));
      useDirectoryStore.setState(originalDirectory, true);
      useSessionUIStore.setState(originalSessionUI, true);
    }
  });

  test('on the phone a link an extension opens in its workspace tab keeps the drawer open on that tab', async () => {
    const originalGuests = useGuestsStore.getState();
    const tasksUrl = 'https://tasks.example.com/tasks/DEMO-12';
    const otherUrl = 'https://example.org/notes';
    const external: string[] = [];
    win.open = (url) => { external.push(String(url)); return null; };
    Object.assign(win, { __OPENCHAMBER_SURFACE__: 'mobile' });
    useGuestsStore.setState({ guests: [{
      id: 'tasks', name: 'Tasks', icon: 'task', entry: 'panel/index.html', entryMobile: true,
      capabilities: { requested: ['links'], granted: ['links'] },
      links: { action: 'open', keys: ['DEMO'], urls: {
        origin: 'https://tasks.example.com', identifierPattern: '^[A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16}$', itemTemplate: '/tasks/{id}',
        patterns: [{ path: '^/tasks/([A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16})(?:/|$)' }],
      } },
    }] });
    const originalUI = useUIStore.getState();
    const originalSessionUI = useSessionUIStore.getState();
    // The drawer's Work status tab shows this chat with only Context sources.
    const otherSections = WORK_STATUS_SECTION_IDS.filter((id) => id !== 'contextSources');
    useUIStore.setState({ workStatusHiddenSections: otherSections, mobileWorkStatusHiddenSections: otherSections });
    useSessionUIStore.setState({ currentSessionId: sessionId });
    const { MobileWorkspaceDrawer } = await import('@/apps/MobileWorkspaceDrawer');
    const { createWebAPIs } = await import('../../../../browser/src/api/index');
    const theme = getDefaultTheme(false);
    const themeContext: ThemeContextValue = {
      currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
      reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
      themeMode: 'light', setThemeMode: () => {},
      lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
    };
    // The phone shell around the real drawer, wired the way MobileApp wires it.
    function Drawer() {
      const [open, setOpen] = React.useState(true);
      const [tab, setTab] = React.useState<MobileWorkspaceTab>('status');
      React.useEffect(() => connectMobileWorkspaceOpener((request) => { setTab(request.tab); setOpen(true); }), []);
      return (
        <MobileWorkspaceDrawer
          open={open}
          onClose={() => setOpen(false)}
          tab={tab}
          onTabChange={setTab}
          registerPreviewBackHandler={() => undefined}
          pendingChangesDiff={null}
          pendingChangesCommit={null}
          onOpenPlan={() => undefined}
          onOpenReceivedPage={() => undefined}
        />
      );
    }
    const drawer = () => document.querySelector('section[role="dialog"]');
    const guestPanel = () => drawer()?.querySelector('iframe') ?? null;
    // A row's own button is the first child of the row, beside its label.
    const row = (title: string) => Array.from(document.querySelectorAll('div'))
      .find((element) => element.firstElementChild?.tagName === 'BUTTON' && element.textContent?.includes(title))
      ?.querySelector('button');
    try {
      await act(async () => root.render(
        <I18nProvider>
          <ThemeSystemContext.Provider value={themeContext}>
            <RuntimeAPIContext.Provider value={createWebAPIs()}>
              <SyncProvider sdk={sdk} directory={directory}>
                <Drawer />
              </SyncProvider>
            </RuntimeAPIContext.Provider>
          </ThemeSystemContext.Provider>
        </I18nProvider>,
      ));
      await publish([
        { id: 'tasks:DEMO-12', kind: 'external', thread: 'issue', identifier: 'DEMO-12', title: 'Claimed task', url: tasksUrl, linkedAt: 3 },
        { id: 'notes', kind: 'external', thread: 'issue', identifier: 'NOTES', title: 'Plain notes', url: otherUrl, linkedAt: 4 },
      ]);
      expect(drawer()?.getAttribute('aria-hidden')).toBe('false');
      expect(guestPanel()).toBeNull();
      expect(row('Claimed task')).toBeTruthy();

      await act(async () => { row('Claimed task')?.click(); });
      // The lazily loaded extension panel mounts once its chunk resolves.
      for (let attempt = 0; attempt < 100 && !guestPanel(); attempt += 1) {
        await act(async () => { await new Promise((resolve) => win.setTimeout(resolve, 5)); });
      }
      expect(drawer()?.getAttribute('aria-hidden')).toBe('false');
      expect(guestPanel()).not.toBeNull();
      expect(guestPanel()?.closest('.hidden')).toBeNull();
      expect(drawer()?.querySelector('[aria-selected="true"]')?.textContent).toContain('Tasks');
      expect(external).toEqual([]);

      // A link that leaves the app still leaves Work status and closes the drawer.
      await act(async () => {
        Array.from(drawer()?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])
          .find((tab) => (tab.getAttribute('aria-label') ?? tab.textContent)?.includes('Work status'))?.click();
      });
      await act(async () => { row('Plain notes')?.click(); });
      expect(external).toEqual([otherUrl]);
      expect(drawer()?.getAttribute('aria-hidden')).toBe('true');
    } finally {
      Reflect.deleteProperty(win, '__OPENCHAMBER_SURFACE__');
      useGuestsStore.setState(originalGuests, true);
      useUIStore.setState(originalUI, true);
      useSessionUIStore.setState(originalSessionUI, true);
      useGuestItemStore.setState({ pendingItemByGuest: {} });
    }
  });
});
