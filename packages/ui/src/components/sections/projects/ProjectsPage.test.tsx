import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';

import type { ProjectEntry } from '@/lib/api/types';
import { projectPathFromId } from '@/lib/projectId';
import type { ProjectSettingsTab } from './projectSettingsTabs';

type FetchStub = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const notFound: FetchStub = async () => new Response('{}', { status: 404 });

const setupWith = (commands: string[]) => ({
  trust: { hash: null, trusted: true },
  setupWorktree: commands,
  setupWorktreeWait: false,
  teardownWorktree: [],
  projectActions: [],
  projectActionsPrimaryId: null,
  draftStarters: [],
  shared: {
    status: 'missing', path: '.openchamber/project.json', setupWorktree: [], setupWorktreeWait: null,
    teardownWorktree: [], projectActions: [], draftStarters: [], plansDir: null,
  },
  personal: {
    setupWorktree: commands, setupWorktreeWait: null, setupWorktreeMode: 'append', teardownWorktree: [],
    createWorktreeCommand: '', projectActions: [], projectActionsPrimaryId: null, draftStarters: [],
    hiddenSharedActionIds: [], sharedTrust: null, notesTodosInRepository: false,
  },
});

describe('ProjectsPage', () => {
  let dom: Window;
  let root: Root | undefined;
  let restoreStores = () => {};
  let closed: string[] = [];
  let respond: FetchStub = notFound;
  const globals = new Map<string, PropertyDescriptor | undefined>();

  const projects: ProjectEntry[] = [
    { id: 'alpha', path: '/repo/alpha', label: 'Alpha' },
    { id: 'beta', path: '/repo/beta', label: 'Beta' },
  ];

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    // The tab strip and the scroll area measure themselves, the confirm dialog
    // mounts through a portal, and the project's setup read goes through fetch.
    const values = {
      window: dom, document: dom.document, navigator: dom.navigator,
      HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node,
      HTMLInputElement: dom.HTMLInputElement,
      DocumentFragment: dom.DocumentFragment, MutationObserver: dom.MutationObserver,
      ResizeObserver: dom.ResizeObserver, MouseEvent: dom.MouseEvent,
      PointerEvent: dom.PointerEvent, Event: dom.Event, CustomEvent: dom.CustomEvent,
      FocusEvent: dom.FocusEvent, KeyboardEvent: dom.KeyboardEvent,
      getComputedStyle: dom.getComputedStyle.bind(dom),
      requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
      cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
      localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
      fetch: (input: RequestInfo | URL, init?: RequestInit) => respond(input, init),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [key, value] of Object.entries(values)) {
      globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    closed = [];
    respond = notFound;
  });

  afterEach(async () => {
    const mountedRoot = root;
    if (mountedRoot) await act(async () => { mountedRoot.unmount(); });
    root = undefined;
    restoreStores();
    await dom.happyDOM.close();
    for (const [key, value] of globals) {
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    }
    globals.clear();
  });

  // Loaded after the DOM globals exist: the dialog's portal checks for a
  // document when its module loads.
  const render = async ({ selectedId = 'beta', tab = 'general' }: { selectedId?: string; tab?: ProjectSettingsTab } = {}) => {
    const { createRoot } = await import('react-dom/client');
    const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
    const { I18nProvider } = await import('@/lib/i18n');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const { useUIStore } = await import('@/stores/useUIStore');
    const { useProjectSettingsTabStore } = await import('./projectSettingsTabs');
    const { ProjectsPage } = await import('./ProjectsPage');

    const initialProjects = useProjectsStore.getState();
    const initialSelectedId = useUIStore.getState().settingsProjectsSelectedId;
    const initialTab = useProjectSettingsTabStore.getState().tab;
    restoreStores = () => {
      useProjectsStore.setState({ projects: initialProjects.projects, removeProject: initialProjects.removeProject });
      useUIStore.setState({ settingsProjectsSelectedId: initialSelectedId });
      useProjectSettingsTabStore.setState({ tab: initialTab });
    };
    useProjectsStore.setState({ projects, removeProject: (id) => { closed.push(id); } });
    useUIStore.setState({ settingsProjectsSelectedId: selectedId });
    useProjectSettingsTabStore.setState({ tab });

    const container = document.createElement('div');
    document.body.append(container);
    const mountedRoot = createRoot(container);
    root = mountedRoot;
    await act(async () => {
      mountedRoot.render(<ThemeSystemProvider><I18nProvider><ProjectsPage /></I18nProvider></ThemeSystemProvider>);
    });
  };

  const buttonsLabelled = (text: string) => Array.from(document.querySelectorAll('button'))
    .filter((button) => button.textContent?.trim() === text);

  const openConfirm = async () => {
    const closeButton = document.querySelector<HTMLButtonElement>('[data-settings-item="projects.close"]');
    if (!closeButton) throw new Error('Missing Close project button');
    expect(closeButton.textContent?.trim()).toBe('Close project');
    await act(async () => { closeButton.click(); });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Close Beta?');
  };

  test('Close project asks first, and Cancel keeps the project', async () => {
    await render();
    await openConfirm();
    const [cancel] = buttonsLabelled('Cancel');
    if (!cancel) throw new Error('Missing Cancel button');
    await act(async () => { cancel.click(); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(closed).toEqual([]);
  });

  test('confirming closes the shown project through the store, as the sidebar does', async () => {
    await render();
    await openConfirm();
    const confirmButton = document.querySelector('[role="dialog"]')
      ?.querySelector<HTMLButtonElement>('[data-slot="dialog-footer"] button:last-child');
    expect(confirmButton?.textContent?.trim()).toBe('Close project');
    await act(async () => { confirmButton?.click(); });
    expect(closed).toEqual(['beta']);
  });

  test('Escape in a setup command restores the saved command and writes nothing', async () => {
    let writes = 0;
    respond = async (input, init) => {
      if (!/\/api\/projects\/[^/]+\/config$/.test(new URL(String(input), 'http://localhost/').pathname)) return notFound(input, init);
      if (init?.method === 'PUT') writes += 1;
      return Response.json(setupWith(['bun install']));
    };
    const command = () => document.querySelector<HTMLInputElement>('input[aria-label="Setup command 1"]');
    const frame = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });

    await render({ tab: 'worktrees' });
    for (let tick = 0; tick < 200 && !command(); tick += 1) await frame();
    const field = command();
    if (!field) throw new Error('Missing setup command');
    await act(async () => {
      field.focus();
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(field, 'bun');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(field.value).toBe('bun');
    await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await frame();
    expect(document.activeElement === field).toBe(false);
    expect(command()?.value).toBe('bun install');
    expect(writes).toBe(0);
  });

  test('a setup command saved while switching projects leaves the next project its own commands', async () => {
    const stored = new Map([
      ['/repo/alpha', ['echo alpha-1', 'echo alpha-2']],
      ['/repo/beta', ['echo beta-1', 'echo beta-2']],
    ]);
    const reads: string[] = [];
    const writes: Array<{ path: string; setupWorktree: string[] }> = [];
    let finishFirstWrite: (() => void) | undefined;
    respond = async (input, init) => {
      const match = /\/api\/projects\/([^/]+)\/config$/.exec(new URL(String(input), 'http://localhost/').pathname);
      if (!match) return notFound(input, init);
      const path = projectPathFromId(decodeURIComponent(match[1]));
      if (init?.method === 'PUT') {
        const { setupWorktree } = JSON.parse(String(init.body));
        writes.push({ path, setupWorktree });
        if (writes.length === 1) await new Promise<void>((resolve) => { finishFirstWrite = resolve; });
        stored.set(path, setupWorktree);
      } else {
        reads.push(path);
      }
      return Response.json(setupWith(stored.get(path) ?? []));
    };
    const shownCommands = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[aria-label^="Setup command "]'))
      .map((field) => field.value);
    const shows = (commands: string[] | undefined) => JSON.stringify(shownCommands()) === JSON.stringify(commands);
    const frame = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });
    const until = async (reached: () => boolean) => {
      for (let tick = 0; tick < 200 && !reached(); tick += 1) await frame();
      expect(reached()).toBe(true);
    };
    const editCommand = async (position: number, text: string) => {
      const field = document.querySelector<HTMLInputElement>(`input[aria-label="Setup command ${position}"]`);
      if (!field) throw new Error(`Missing setup command ${position}`);
      await act(async () => {
        Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    };

    await render({ selectedId: 'alpha', tab: 'worktrees' });
    await until(() => shows(['echo alpha-1', 'echo alpha-2']));
    await editCommand(1, 'echo alpha-1-edited');
    await until(() => finishFirstWrite !== undefined);
    const { useUIStore } = await import('@/stores/useUIStore');
    await act(async () => { useUIStore.getState().setSettingsProjectsSelectedId('beta'); });
    await until(() => shows(['echo beta-1', 'echo beta-2']));

    // Alpha's save finishes after the switch, and the page renders the read that follows it.
    const readsBefore = reads.length;
    await act(async () => { finishFirstWrite?.(); });
    await until(() => reads.length > readsBefore && shows(stored.get(reads[reads.length - 1])));
    expect(shownCommands()).toEqual(['echo beta-1', 'echo beta-2']);

    await editCommand(2, 'echo beta-2-edited');
    await until(() => writes.length === 2);
    expect(writes).toEqual([
      { path: '/repo/alpha', setupWorktree: ['echo alpha-1-edited', 'echo alpha-2'] },
      { path: '/repo/beta', setupWorktree: ['echo beta-1', 'echo beta-2-edited'] },
    ]);

    // Reopening each project shows its own saved commands.
    await act(async () => { useUIStore.getState().setSettingsProjectsSelectedId('alpha'); });
    await until(() => shows(['echo alpha-1-edited', 'echo alpha-2']));
    await act(async () => { useUIStore.getState().setSettingsProjectsSelectedId('beta'); });
    await until(() => shows(['echo beta-1', 'echo beta-2-edited']));
  });

  test('the wait checkbox returns to the saved value when its save fails', async () => {
    let writes = 0;
    respond = async (input, init) => {
      if (!/\/api\/projects\/[^/]+\/config$/.test(new URL(String(input), 'http://localhost/').pathname)) return notFound(input, init);
      if (init?.method === 'PUT') {
        writes += 1;
        return new Response('{}', { status: 500 });
      }
      return Response.json(setupWith([]));
    };
    const waitControl = () => document.querySelector<HTMLElement>('[data-settings-item="projects.worktree.setup.wait"] :is([role="switch"], [role="checkbox"])');
    const until = async (reached: () => boolean) => {
      for (let tick = 0; tick < 200 && !reached(); tick += 1) {
        await act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });
      }
      expect(reached()).toBe(true);
    };

    await render({ tab: 'worktrees' });
    await until(() => waitControl() !== null);
    expect(waitControl()?.getAttribute('aria-checked')).toBe('false');
    await act(async () => { waitControl()?.click(); });
    await until(() => writes === 1);
    await until(() => waitControl()?.getAttribute('aria-checked') === 'false');
  });
});
