import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { I18nProvider } from '@/lib/i18n';
import type { CreateTerminalOptions, TerminalHandlers, TerminalStreamEvent } from '@/lib/api/types';
import { useTerminalStore } from '@/stores/useTerminalStore';
import type { OpenChamberProjectAction } from '@/lib/openchamberConfig';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const toastCalls = {
  error: new Array<string>(),
  info: new Array<string>(),
  success: new Array<string>(),
} satisfies { error: string[]; info: string[]; success: string[] };

const openContextPreviewCalls: Array<{ directory: string; url: string }> = [];
const openContextPanelTabCalls: Array<{ directory: string; mode: string; targetDirectory: string | null | undefined }> = [];
const openExternalCalls: string[] = [];
const detectedDevServer: MockedDetectedDevServer = { command: null, previewUrlHint: null };
const mockedDeviceInfo = { isMobile: false, isTablet: false, hasTouchOnlyPointer: false };
let effectiveDirectory = '/repo';
const projectSetupReads: Array<{ id: string; path: string }> = [];

const uiState = {
  terminalShell: 'zsh',
  terminalLoginShells: ['zsh'],
  terminalOpenOnProjectAction: true,
  setSettingsPage: () => undefined,
  setSettingsDialogOpen: () => undefined,
  setSettingsProjectsSelectedId: () => undefined,
  openContextPreview: (directory: string, url: string) => {
    openContextPreviewCalls.push({ directory, url });
  },
  openContextPanelTab: (directory: string, options: { mode: string; targetDirectory?: string | null }) => {
    openContextPanelTabCalls.push({ directory, mode: options.mode, targetDirectory: options.targetDirectory });
  },
  openContextSurface: () => undefined,
};

const useUiStoreMock = Object.assign(
  <T,>(selector: (state: typeof uiState) => T): T => selector(uiState),
  { getState: () => uiState },
);

const desktopSshState = { instances: [], load: async () => undefined };
const useDesktopSshStoreMock = <T,>(selector: (state: typeof desktopSshState) => T): T => selector(desktopSshState);

type SubscriptionRecord = {
  sessionId: string;
  handlers: TerminalHandlers;
  closed: number;
};

interface MockedActionsState {
  actions: OpenChamberProjectAction[];
}

interface MockedDetectedDevServer {
  command: string | null;
  previewUrlHint: string | null;
  actionId?: string;
}

const createCalls: CreateTerminalOptions[] = [];
const createdSessionId = (index: number): string => {
  const id = createCalls[index]?.sessionId;
  if (!id) throw new Error('missing requested terminal ID');
  return id;
};
const firstSessionId = () => createdSessionId(0);
const secondSessionId = () => createdSessionId(1);
const sendCalls: string[] = [];
const forceKillCalls: string[] = [];
const closeCalls: string[] = [];
const subscriptions: SubscriptionRecord[] = [];
let sessionCounter = 0;
const mockedActionsState: MockedActionsState = {
  actions: [{ id: 'build', name: 'Build', command: 'echo hello', icon: 'build' }],
};

const emitToSession = (sessionId: string, event: TerminalStreamEvent) => {
  subscriptions
    .filter((entry) => entry.sessionId === sessionId && entry.closed === 0)
    .forEach((entry) => entry.handlers.onEvent(event));
};

const terminal = {
  listSessions: async () => [],
  createSession: async (options: CreateTerminalOptions) => {
    createCalls.push(options);
    sessionCounter += 1;
    return {
      sessionId: options.sessionId ?? `session-${sessionCounter}`,
      cols: 80,
      rows: 24,
      status: 'running' as const,
      mode: 'command' as const,
      purpose: options.purpose,
    };
  },
  connect: (sessionId: string, handlers: SubscriptionRecord['handlers']) => {
    const record: SubscriptionRecord = { sessionId, handlers, closed: 0 };
    subscriptions.push(record);
    return {
      close: () => {
        record.closed += 1;
      },
    };
  },
  sendInput: async (sessionId: string, input: string) => {
    sendCalls.push(`${sessionId}:${input}`);
    queueMicrotask(() => {
      emitToSession(sessionId, { type: 'exit', sequence: 1, exitCode: 0, signal: null });
    });
  },
  resize: async () => undefined,
  updateAppearance: async () => undefined,
  close: async (sessionId: string) => {
    closeCalls.push(sessionId);
  },
  restartSession: async () => { throw new Error('not used'); },
  forceKill: async ({ sessionId }: { sessionId?: string }) => {
    forceKillCalls.push(sessionId ?? '');
  },
};

// The right-click menu renders inline, so its items are plain buttons.
mock.module('@/components/ui/context-menu', () => ({
  ContextMenu: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  ContextMenuContent: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  ContextMenuItem: ({ children, onClick, className }: { children: React.ReactNode; onClick?: () => void; className?: string }) => React.createElement('button', { type: 'button', onClick, className }, children),
  ContextMenuSeparator: () => React.createElement('hr'),
  ContextMenuTrigger: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
}));
mock.module('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  TooltipContent: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
}));
mock.module('@/components/ui', () => ({
  toast: {
    error: (message: string) => { toastCalls.error.push(message); },
    info: (message: string) => { toastCalls.info.push(message); },
    success: (message: string) => { toastCalls.success.push(message); },
  },
}));
mock.module('@/components/icon/Icon', () => ({ Icon: ({ name, className }: { name: string; className?: string }) => React.createElement('span', { 'data-icon': name, className }) }));
mock.module('@/hooks/useRuntimeAPIs', () => ({ useRuntimeAPIs: () => ({ terminal, runtime: { isVSCode: false, platform: 'web' } }) }));
mock.module('@/lib/device', () => ({ useDeviceInfo: () => mockedDeviceInfo }));
// Modules under test import other desktop helpers too; keep the real ones.
const desktop = await import('@/lib/desktop');
mock.module('@/lib/desktop', () => ({ ...desktop, isDesktopShell: () => false }));
mock.module('@/stores/useUIStore', () => ({ useUIStore: useUiStoreMock }));
mock.module('@/contexts/useThemeSystem', () => ({ useThemeSystem: () => ({ currentTheme: { metadata: { variant: 'dark' }, colors: { surface: { background: '#000' }, syntax: { base: { foreground: '#fff' } } } } }) }));
mock.module('@/stores/useDesktopSshStore', () => ({ useDesktopSshStore: useDesktopSshStoreMock }));
const urls = await import('@/lib/url');
mock.module('@/lib/url', () => ({ ...urls, openExternalUrl: async (url: string) => { openExternalCalls.push(url); } }));
const openchamberConfig = await import('@/lib/openchamberConfig');
mock.module('@/lib/openchamberConfig', () => ({
  ...openchamberConfig,
  getProjectActionsState: async () => mockedActionsState,
  getProjectSetup: async (projectRef: { id: string; path: string }) => {
    projectSetupReads.push(projectRef);
    return {
    trust: mockedActionsState.actions.some((action) => action.source === 'shared')
      ? { hash: 'sha256:shared', trusted: false }
      : { hash: null, trusted: true },
    setupWorktree: [],
    setupWorktreeWait: false,
    projectActions: mockedActionsState.actions.map((action) => ({ ...action, source: action.source ?? 'personal' })),
    projectActionsPrimaryId: null,
    draftStarters: [],
    shared: { status: 'missing', path: '.openchamber/project.json', setupWorktree: [], setupWorktreeWait: null, projectActions: mockedActionsState.actions.filter((action) => action.source === 'shared'), draftStarters: [], plansDir: null },
    personal: { setupWorktree: [], setupWorktreeWait: null, setupWorktreeMode: 'append', projectActions: mockedActionsState.actions.filter((action) => action.source !== 'shared'), projectActionsPrimaryId: null, draftStarters: [], hiddenSharedActionIds: [], sharedTrust: null },
    };
  },
  updateProjectSetup: async () => true,
}));
mock.module('@/lib/browser/announcedServers', () => ({ setAnnouncedDevServers: () => undefined }));
mock.module('@/hooks/useEffectiveDirectory', () => ({ useEffectiveDirectory: () => effectiveDirectory }));
mock.module('@/lib/detectDevServer', () => ({
  detectDevServerCommand: async () => (
    detectedDevServer.command
      ? { command: detectedDevServer.command, previewUrlHint: detectedDevServer.previewUrlHint ?? undefined, actionId: detectedDevServer.actionId }
      : null
  ),
  readPackageJsonScripts: async () => ({}),
}));

const { HeaderProjectAction } = await import('./HeaderProjectControls');
const { ProjectActionsScope } = await import('./ProjectActionsScope');
const { getSharedTrustConfirmationSnapshot, settleSharedTrustConfirmation } = await import('@/lib/sharedTrustConfirmation');

describe('HeaderProjectAction lifecycle', () => {
  let windowInstance: Window;
  let root: Root;
  let host: HTMLDivElement;
  const scheduledWindowTimeouts = new Map<ReturnType<Window['setTimeout']>, { delay: number; run: () => void }>();

  const runWindowTimeouts = async (delay: number) => {
    const matching = [...scheduledWindowTimeouts.entries()].filter(([, timeout]) => timeout.delay === delay);
    for (const [id] of matching) scheduledWindowTimeouts.delete(id);
    await act(async () => {
      for (const [, timeout] of matching) timeout.run();
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    windowInstance = new Window({ url: 'http://localhost/' });
    scheduledWindowTimeouts.clear();
    const originalSetTimeout = windowInstance.setTimeout.bind(windowInstance);
    const originalClearTimeout = windowInstance.clearTimeout.bind(windowInstance);
    windowInstance.setTimeout = (callback, delay = 0, ...args) => {
      const id = originalSetTimeout(() => undefined, 0);
      originalClearTimeout(id);
      scheduledWindowTimeouts.set(id, { delay, run: () => callback(...args) });
      return id;
    };
    windowInstance.clearTimeout = (id) => {
      if (id !== undefined) scheduledWindowTimeouts.delete(id);
    };
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      navigator: windowInstance.navigator,
      Node: windowInstance.Node,
      Element: windowInstance.Element,
      HTMLElement: windowInstance.HTMLElement,
      Event: windowInstance.Event,
      MouseEvent: windowInstance.MouseEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    useTerminalStore.getState().clearAll();
    createCalls.length = 0;
    sendCalls.length = 0;
    forceKillCalls.length = 0;
    closeCalls.length = 0;
    subscriptions.length = 0;
    toastCalls.error.length = 0;
    toastCalls.info.length = 0;
    toastCalls.success.length = 0;
    openContextPreviewCalls.length = 0;
    openContextPanelTabCalls.length = 0;
    uiState.terminalOpenOnProjectAction = true;
    openExternalCalls.length = 0;
    detectedDevServer.command = null;
    detectedDevServer.previewUrlHint = null;
    detectedDevServer.actionId = undefined;
    mockedDeviceInfo.isMobile = true;
    effectiveDirectory = '/repo';
    uiState.terminalOpenOnProjectAction = true;
    projectSetupReads.length = 0;
    sessionCounter = 0;
    mockedActionsState.actions = [{ id: 'build', name: 'Build', command: 'echo hello', icon: 'build' }];
    getSafeStorage().clear();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  const renderButton = async ({
    projectPath = '/repo',
    directory = '/repo',
  }: { projectPath?: string; directory?: string } = {}) => {
    await act(async () => {
      root.render(
        React.createElement(I18nProvider, null,
          React.createElement(ProjectActionsScope, {
            projectRef: { id: 'project-1', path: projectPath },
            directory,
            allowMobile: true,
          }, React.createElement(HeaderProjectAction, { buttonClassName: '' })),
        ),
      );
    });
    await act(async () => { await Promise.resolve(); });
  };

  // The run or stop button; the preview globe can stand before it.
  // Auto-discovery is already a verb phrase, so its button is named without "Run".
  const runButton = () => host.querySelector<HTMLButtonElement>('button[aria-label^="Run "], button[aria-label^="Stop "], button[aria-label="Auto-discover dev server"]');
  const primaryLabel = () => runButton()?.getAttribute('aria-label') ?? '';
  const menuItem = (name: string) => [...host.querySelectorAll('button')]
    .find((button) => button.textContent === name);

  test('the first project action is the default, with auto-discovery last in the menu', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [
      { id: 'dev', name: 'Dev', command: 'bun run dev' },
      { id: 'build', name: 'Build', command: 'echo hello' },
    ];
    await renderButton();

    expect(primaryLabel()).toContain('Dev');
    const items = [...host.querySelectorAll('button')].map((button) => button.textContent);
    expect(items.slice(-3)).toEqual(['Dev', 'Build', 'Auto-discover dev server']);
  });

  test('auto-discovery is the default when the project has no actions', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [];
    await renderButton();

    expect(primaryLabel()).toContain('Auto-discover dev server');
  });

  test('auto-discovery does not run an untrusted shared dev action when trust is skipped', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [{ id: 'dev', name: 'Dev server', command: 'bun run dev', source: 'shared' }];
    detectedDevServer.command = 'bun run dev';
    detectedDevServer.actionId = 'dev';
    await renderButton();

    await act(async () => {
      menuItem('Auto-discover dev server')?.click();
      await Promise.resolve();
    });

    expect(getSharedTrustConfirmationSnapshot()?.actions).toEqual([
      { id: 'dev', name: 'Dev server', command: 'bun run dev' },
    ]);
    expect(createCalls).toHaveLength(0);

    await act(async () => {
      settleSharedTrustConfirmation('skip');
      await Promise.resolve();
    });
    expect(createCalls).toHaveLength(0);

    await act(async () => {
      menuItem('Auto-discover dev server')?.click();
      await Promise.resolve();
    });
    expect(getSharedTrustConfirmationSnapshot()?.actions).toHaveLength(1);
    await act(async () => {
      settleSharedTrustConfirmation('trust');
      await Promise.resolve();
    });
    const created = createCalls[0];
    if (created?.mode !== 'command') throw new Error('expected command terminal');
    expect(created.command).toBe('bun run dev');
  });

  test('auto-discovery in a worktree session reads the project\'s setup and trust', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [{ id: 'dev', name: 'Dev server', command: 'bun run dev', source: 'shared' }];
    detectedDevServer.command = 'bun run dev';
    detectedDevServer.actionId = 'dev';
    effectiveDirectory = '/worktrees/feature';
    await renderButton({ projectPath: '/repo', directory: '/worktrees/feature' });

    await act(async () => {
      menuItem('Auto-discover dev server')?.click();
      await Promise.resolve();
    });

    // The same config the menu reads, so trust given in one counts in the other.
    expect(projectSetupReads.at(-1)).toEqual({ id: 'project-1', path: '/repo' });
    await act(async () => {
      settleSharedTrustConfirmation('skip');
      await Promise.resolve();
    });
  });

  test('the picked action is still selected after the button mounts again', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [
      { id: 'dev', name: 'Dev', command: 'bun run dev' },
      { id: 'build', name: 'Build', command: 'echo hello' },
    ];
    await renderButton();
    await act(async () => {
      menuItem('Auto-discover dev server')?.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    await act(async () => root.unmount());
    root = createRoot(host);
    await renderButton();

    expect(primaryLabel()).toContain('Auto-discover dev server');
  });

  test('adopting a saved URL action does not auto-open a different output URL', async () => {
    mockedActionsState.actions = [{ id: 'build', name: 'Build', command: 'echo hello', autoOpenUrl: true, openUrl: 'http://localhost:4000' }];
    const originalList = terminal.listSessions;
    Object.assign(terminal, { listSessions: async () => [{
      sessionId: 'peer-run', cwd: '/repo', status: 'running', createdAt: 1, mode: 'command',
      purpose: { type: 'project-action', actionId: 'build', executionId: 'peer-execution' },
    }] });
    try {
      await renderButton();
      await act(async () => { emitToSession('peer-run', { type: 'snapshot', sequence: 1, status: 'running', data: 'Local: http://localhost:5173/\n' }); });
      expect(openExternalCalls).toEqual([]);
    } finally { terminal.listSessions = originalList; }
  });

  test('a second run keeps its tab and displays fresh output under a new terminal ID', async () => {
    const originalCreate = terminal.createSession;
    Object.assign(terminal, { createSession: async (options: CreateTerminalOptions) => {
      createCalls.push(options);
      return { sessionId: options.sessionId, cols: 80, rows: 24, status: 'running', mode: 'command', purpose: options.purpose };
    } });
    try {
      await renderButton();
      const button = runButton();
      if (!button) throw new Error('missing action button');
      await act(async () => { button.click(); });
      const tab = useTerminalStore.getState().getDirectoryState('/repo')?.tabs.find((tab) => tab.purpose.type === 'project-action');
      if (!tab?.terminalSessionId) throw new Error('missing action terminal');
      const originalSessionId = tab.terminalSessionId;
      await act(async () => {
        emitToSession(originalSessionId, { type: 'snapshot', status: 'running', sequence: 5, data: 'old output' });
        emitToSession(originalSessionId, { type: 'exit', sequence: 6 });
      });
      await act(async () => { button.click(); });
      expect(secondSessionId()).not.toBe(firstSessionId());
      await act(async () => {
        emitToSession(secondSessionId(), { type: 'snapshot', status: 'running', sequence: 1, data: 'new output' });
      });
      const buffer = useTerminalStore.getState().getBuffer('/repo', tab.id);
      expect(buffer.chunks.map(chunk => chunk.data).join('')).toBe('new output');
    } finally { terminal.createSession = originalCreate; }
  });

  test('a stale rerun adopts the server run without closing it', async () => {
    await renderButton();
    const button = runButton();
    if (!button) throw new Error('missing action button');
    await act(async () => { button.click(); });
    await act(async () => { emitToSession(firstSessionId(), { type: 'exit', sequence: 2 }); });
    const originalList = terminal.listSessions;
    const serverSession = {
      sessionId: firstSessionId(), cwd: '/repo', status: 'running', createdAt: 1,
      mode: 'command', purpose: { type: 'project-action', actionId: 'build', executionId: 'other-client-new-run' },
    };
    Object.assign(terminal, { listSessions: async () => [serverSession] });
    try {
      await act(async () => { button.click(); });
      expect(closeCalls).toEqual([]);
      const tab = useTerminalStore.getState().getDirectoryState('/repo')?.tabs.find((tab) => tab.purpose.type === 'project-action');
      expect(tab?.purpose).toEqual(serverSession.purpose);
    } finally {
      terminal.listSessions = originalList;
    }
  });

  test('parent action manual URL opens in the current worktree panel', async () => {
    effectiveDirectory = '/repo-worktree';
    mockedActionsState.actions = [{ id: 'build', name: 'Build', command: 'echo hello', runIn: 'parent', autoOpenUrl: true, openUrl: 'http://localhost:4000' }];
    await renderButton({ projectPath: '/repo', directory: '/repo-worktree' });
    const button = runButton();
    if (!button) throw new Error('missing action button');
    await act(async () => { button.click(); });
    expect(openContextPreviewCalls).toEqual([{ directory: '/repo-worktree', url: 'http://localhost:4000/' }]);
  });

  test('runs, stops, and reruns on the same action tab while cleaning old subscriptions once', async () => {
    await renderButton();

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    const firstTab = useTerminalStore.getState().getDirectoryState('/repo')?.tabs.find((tab) => tab.purpose.type === 'project-action');
    expect(firstTab?.terminalSessionId).toBe(firstSessionId());
    expect(firstTab?.purpose.type).toBe('project-action');
    const firstExecution = firstTab?.purpose.type === 'project-action' ? firstTab.purpose.executionId : null;
    expect(firstExecution).not.toBeNull();

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const stoppedTab = useTerminalStore.getState().getDirectoryState('/repo')?.tabs.find((tab) => tab.purpose.type === 'project-action');
    expect(stoppedTab?.lifecycle).toBe('exited');
    expect(stoppedTab?.purpose).toEqual({ type: 'project-action', actionId: 'build', executionId: null });

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    const rerunTab = useTerminalStore.getState().getDirectoryState('/repo')?.tabs.find((tab) => tab.purpose.type === 'project-action');
    expect(rerunTab?.id).toBe(firstTab?.id);
    expect(rerunTab?.terminalSessionId).toBe(secondSessionId());
    expect(rerunTab?.lifecycle).toBe('running');
    const secondExecution = rerunTab?.purpose.type === 'project-action' ? rerunTab.purpose.executionId : null;
    expect(secondExecution).not.toBeNull();
    expect(secondExecution).not.toBe(firstExecution);

    expect(createCalls).toHaveLength(2);
    expect(sendCalls).toEqual([`${firstSessionId()}:\x03`]);
    expect(forceKillCalls).toEqual([]);
    expect(closeCalls).toEqual([]);
    expect(subscriptions.map((entry) => entry.closed)).toEqual([1, 1, 0]);
  });

  test('Stop on a run in an isolated space reaches the space\'s server', async () => {
    const space = '/spaces/a1b2c3d4e5f6/repo';
    effectiveDirectory = space;
    const original = { connect: terminal.connect, sendInput: terminal.sendInput, forceKill: terminal.forceKill };
    // The run lives on the space's server and keeps running after Ctrl-C. This computer's server does not know it and answers as the real one does.
    const onSpace = (directory?: string | null) => directory?.startsWith('/spaces/a1b2c3d4e5f6') === true;
    Object.assign(terminal, {
      connect: (sessionId: string, handlers: TerminalHandlers, directory?: string | null) => {
        if (onSpace(directory)) return original.connect(sessionId, handlers);
        queueMicrotask(() => handlers.onError?.(new Error('Terminal session not found'), true));
        return { close: () => undefined };
      },
      sendInput: async (sessionId: string, input: string, directory?: string | null) => {
        if (onSpace(directory)) sendCalls.push(`${sessionId}:${input}`);
      },
      forceKill: async ({ sessionId, cwd }: { sessionId?: string; cwd?: string }) => {
        if (onSpace(cwd)) forceKillCalls.push(sessionId ?? '');
      },
    });
    const actionLifecycle = () => useTerminalStore.getState().getDirectoryState(space)?.tabs.find((entry) => entry.purpose.type === 'project-action')?.lifecycle;
    try {
      await renderButton({ projectPath: '/repo', directory: space });
      const button = runButton();
      if (!button) throw new Error('missing action button');
      await act(async () => { button.click(); });
      const exited = new Promise<void>((resolve) => {
        const stop = useTerminalStore.subscribe(() => {
          if (actionLifecycle() !== 'exited') return;
          stop();
          resolve();
        });
      });
      await act(async () => {
        button.click();
        await exited;
      });

      expect(sendCalls).toEqual([`${firstSessionId()}:\x03`]);
      expect(forceKillCalls).toEqual([firstSessionId()]);
      expect(actionLifecycle()).toBe('exited');
    } finally {
      Object.assign(terminal, original);
    }
  });

  test('default action runs in the current worktree and stores its tab there', async () => {
    effectiveDirectory = '/repo-worktree';
    await renderButton({ projectPath: '/repo', directory: '/repo-worktree' });

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(createCalls).toHaveLength(1);
    expect(createCalls[0]?.cwd).toBe('/repo-worktree');
    expect(useTerminalStore.getState().getDirectoryState('/repo-worktree')?.tabs.some((tab) => tab.purpose.type === 'project-action' && tab.purpose.actionId === 'build')).toBe(true);
    expect(useTerminalStore.getState().getDirectoryState('/repo')?.tabs.some((tab) => tab.purpose.type === 'project-action') ?? false).toBe(false);
    expect(openContextPanelTabCalls).toEqual([{ directory: '/repo-worktree', mode: 'terminal', targetDirectory: null }]);
  });

  test('with the terminal setting off, an action runs without switching the panel', async () => {
    uiState.terminalOpenOnProjectAction = false;
    effectiveDirectory = '/repo-worktree';
    await renderButton({ projectPath: '/repo', directory: '/repo-worktree' });

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(createCalls).toHaveLength(1);
    expect(useTerminalStore.getState().getDirectoryState('/repo-worktree')?.tabs.some((tab) => tab.purpose.type === 'project-action' && tab.purpose.actionId === 'build')).toBe(true);
    expect(openContextPanelTabCalls).toEqual([]);
  });

  test('parent action runs in the parent checkout, stores its tab there, and reveals it from the live worktree host', async () => {
    mockedActionsState.actions = [{ id: 'build', name: 'Build', command: 'echo hello', icon: 'build', runIn: 'parent' }];
    effectiveDirectory = '/repo-worktree';
    await renderButton({ projectPath: '/repo', directory: '/repo-worktree' });

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(createCalls).toHaveLength(1);
    expect(createCalls[0]?.cwd).toBe('/repo');
    expect(useTerminalStore.getState().getDirectoryState('/repo')?.tabs.some((tab) => tab.purpose.type === 'project-action' && tab.purpose.actionId === 'build')).toBe(true);
    expect(useTerminalStore.getState().getDirectoryState('/repo-worktree')?.tabs.some((tab) => tab.purpose.type === 'project-action') ?? false).toBe(false);
    expect(openContextPanelTabCalls).toEqual([{ directory: '/repo-worktree', mode: 'terminal', targetDirectory: '/repo' }]);
  });

  test('project action reveal uses the live effective host instead of the sticky action context directory', async () => {
    effectiveDirectory = '/live-host';
    await renderButton({ projectPath: '/repo', directory: '/repo-worktree' });

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(createCalls).toHaveLength(1);
    expect(createCalls[0]?.cwd).toBe('/repo-worktree');
    expect(openContextPanelTabCalls).toEqual([{ directory: '/live-host', mode: 'terminal', targetDirectory: '/repo-worktree' }]);
  });

  test('project action starts without revealing its terminal when the setting is off', async () => {
    uiState.terminalOpenOnProjectAction = false;
    await renderButton();

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(createCalls).toHaveLength(1);
    expect(useTerminalStore.getState().getDirectoryState('/repo')?.tabs.some((tab) => tab.purpose.type === 'project-action' && tab.purpose.actionId === 'build')).toBe(true);
    expect(openContextPanelTabCalls).toEqual([]);
  });

  test('auto-discover without a preview hint settles on an announced localhost URL in context preview only', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [];
    detectedDevServer.command = 'bun run dev';
    await renderButton();

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    const autoDiscoverTab = useTerminalStore.getState().getDirectoryState('/repo')?.tabs.find((tab) => (
      tab.purpose.type === 'project-action' && tab.purpose.actionId === '__openchamber_auto_discover_preview__'
    ));
    expect(autoDiscoverTab?.terminalSessionId).toBe(firstSessionId());

    await act(async () => {
      emitToSession(firstSessionId(), {
        type: 'data',
        data: 'Ready at http://127.0.0.1:4321\n',
        sequence: 1,
        replayData: undefined,
      });
    });
    await runWindowTimeouts(3_000);

    expect(openContextPreviewCalls).toEqual([{ directory: '/repo', url: 'http://127.0.0.1:4321' }]);
    expect(openExternalCalls).toEqual([]);
    await runWindowTimeouts(15_000);
    expect(openContextPanelTabCalls).toEqual([]);
  });

  test('auto-discover opens its terminal when no preview URL appears before the fallback timeout', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [];
    detectedDevServer.command = 'bun run dev';
    effectiveDirectory = '/repo-worktree';
    await renderButton({ projectPath: '/repo', directory: '/repo' });

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(openContextPanelTabCalls).toEqual([]);
    effectiveDirectory = '/switched-after-launch';
    await runWindowTimeouts(15_000);
    expect(openContextPanelTabCalls).toEqual([{ directory: '/repo-worktree', mode: 'terminal', targetDirectory: '/repo' }]);
  });

  test('unmount closes active subscriptions and cancels pending preview timeouts', async () => {
    mockedDeviceInfo.isMobile = false;
    mockedActionsState.actions = [];
    detectedDevServer.command = 'bun run dev';
    effectiveDirectory = '/repo-worktree';
    await renderButton({ projectPath: '/repo', directory: '/repo' });

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(subscriptions.length).toBeGreaterThan(0);
    expect(subscriptions.every((entry) => entry.closed === 0)).toBe(true);

    await act(async () => {
      root.unmount();
    });

    expect(subscriptions.every((entry) => entry.closed === 1)).toBe(true);

    effectiveDirectory = '/switched-after-unmount';
    await runWindowTimeouts(15_000);
    expect(openContextPanelTabCalls).toEqual([]);
  });

  test('stops watching running subscriptions when their execution directory leaves the watched set', async () => {
    mockedActionsState.actions = [{ id: 'build', name: 'Build', command: 'echo hello', icon: 'build', runIn: 'parent' }];
    effectiveDirectory = '/repo-worktree';
    await renderButton({ projectPath: '/repo', directory: '/repo-worktree' });

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(subscriptions.length).toBeGreaterThan(0);
    expect(subscriptions.every((entry) => entry.closed === 0)).toBe(true);

    await renderButton({ projectPath: '/other-repo', directory: '/other-repo' });

    expect(subscriptions.every((entry) => entry.closed === 1)).toBe(true);
  });

  test('manual action URL does not open a second output-derived URL', async () => {
    mockedActionsState.actions = [{
      id: 'build',
      name: 'Build',
      command: 'echo hello',
      icon: 'build',
      autoOpenUrl: true,
      openUrl: '127.0.0.1:3000',
    }];
    await renderButton();

    const primaryButton = runButton();
    if (!primaryButton) {
      throw new Error('expected primary button');
    }

    await act(async () => {
      primaryButton.dispatchEvent(new Event('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(openContextPreviewCalls).toEqual([{ directory: '/repo', url: 'http://127.0.0.1:3000/' }]);
    expect(openExternalCalls).toEqual([]);

    await act(async () => {
      emitToSession(firstSessionId(), {
        type: 'data',
        data: 'Server listening at http://127.0.0.1:4000\n',
        sequence: 1,
        replayData: undefined,
      });
      await Promise.resolve();
    });

    expect(openContextPreviewCalls).toEqual([{ directory: '/repo', url: 'http://127.0.0.1:3000/' }]);
    expect(openExternalCalls).toEqual([]);
  });
});
