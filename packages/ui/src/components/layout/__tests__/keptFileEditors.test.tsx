import { expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';

const folder = (name: string) => `/chats/${name}`;

/** Two panels and the real panes over chats that each have a folder of their own; only the server is replaced. */
const withChats = async (names: string[], run: (chats: {
  open: (name: string, file: string) => Promise<void>;
  show: (name: string) => Promise<void>;
  frames: () => HTMLIFrameElement[];
  hidden: (frame: HTMLIFrameElement | undefined) => boolean;
  text: () => string;
}) => Promise<void>) => {
  const dom = installDom(() => new Promise<Response>(() => {}));
  // The text editor's virtualizer asks for these by name.
  for (const name of ['Document', 'HTMLInputElement', 'HTMLTextAreaElement', 'ShadowRoot', 'CSSStyleSheet'] as const) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: dom.window[name] });
  }
  const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
  const { ChatColumnSessionContext } = await import('@/components/chat/chatColumnSession');
  const { TooltipProvider } = await import('@/components/ui/tooltip');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../browser/src/api');
  const { useConfigStore } = await import('@/stores/useConfigStore');
  const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
  const { useFilesViewTabsStore } = await import('@/stores/useFilesViewTabsStore');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { ContextPanel } = await import('../ContextPanel');
  const { ContextSurfacePanes } = await import('../ContextSurfacePanes');
  const before = { projects: useProjectsStore.getState(), ui: useUIStore.getState(), directory: useDirectoryStore.getState(), session: useSessionUIStore.getState(), config: useConfigStore.getState() };
  const web = createWebAPIs();
  const runtime = { ...web, files: {
    ...web.files,
    readFile: async (path: string) => ({ path, content: path.endsWith('.drawio') ? '<mxfile></mxfile>' : `text of ${path}` }),
    statFile: async (path: string) => ({ path, isFile: true, size: 20, mtimeMs: 1 }),
  } };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const settle = async () => {
    for (let round = 0; round < 30; round += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  };
  const show = async (name: string) => {
    await act(async () => useSessionUIStore.getState().setCurrentSession(`ses_${name}`, folder(name)));
    await settle();
  };
  try {
    localStorage.clear();
    useProjectsStore.setState({ projects: names.map((name) => ({ id: name, path: folder(name) })) });
    useConfigStore.setState({ settingsDefaultFileViewerPreview: true });
    useFilesViewTabsStore.setState({ byRoot: {} });
    useUIStore.setState({ contextPanelByDirectory: {}, layoutAnimations: false, contextEditorVisible: true, contextEditorTreeVisible: false });
    const [first = ''] = names;
    useDirectoryStore.setState({ currentDirectory: folder(first) });
    useSessionUIStore.setState({ currentSessionId: `ses_${first}`, currentSessionDirectory: folder(first) });
    await act(async () => root.render(
      <ParityProviders sessionId={`ses_${first}`} directory={folder(first)}>
        {/* The panels follow the chat on screen, not one pinned column. */}
        <ChatColumnSessionContext.Provider value={null}><RuntimeAPIContext.Provider value={runtime}>
          <TooltipProvider>
            <ContextPanel zone="right" />
            <ContextPanel zone="bottom" />
            <ContextSurfacePanes />
          </TooltipProvider>
        </RuntimeAPIContext.Provider></ChatColumnSessionContext.Provider>
      </ParityProviders>,
    ));
    await settle();
    await run({
      open: async (name, file) => {
        await act(async () => useUIStore.getState().openContextFile(folder(name), `${folder(name)}/${file}`));
        await settle();
      },
      show,
      frames: () => [...host.querySelectorAll<HTMLIFrameElement>('iframe.diagrams-iframe')],
      hidden: (frame) => frame?.closest('[inert]') != null,
      text: () => host.querySelector('.cm-content')?.textContent ?? '',
    });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    useProjectsStore.setState(before.projects);
    useUIStore.setState(before.ui);
    useDirectoryStore.setState(before.directory);
    useSessionUIStore.setState(before.session);
    useConfigStore.setState(before.config);
    await dom.restore();
  }
};

test('a diagram keeps its frame while another chat is on screen, with or without files there', () => withChats(['a', 'text', 'empty'], async ({ open, show, frames, hidden, text }) => {
  await open('a', 'plan.drawio');
  const [frame] = frames();
  expect(frame).toBeDefined();
  expect(hidden(frame)).toBe(false);
  frame?.focus();
  expect(document.activeElement).toBe(frame ?? null);

  await show('empty');
  expect(document.activeElement).not.toBe(frame ?? null);
  expect(frames()).toEqual([frame]);
  expect(hidden(frame)).toBe(true);

  await show('text');
  await open('text', 'notes.txt');
  expect(text()).toContain('text of /chats/text/notes.txt');
  expect(frames()).toEqual([frame]);
  expect(hidden(frame)).toBe(true);

  await show('a');
  expect(frames()).toEqual([frame]);
  expect(hidden(frame)).toBe(false);
  expect(text()).toBe('');
}), 60_000);

test('only the two folders left last keep their diagrams, and a line jump in the shown chat leaves them alone', () => withChats(['a', 'b', 'c', 'd'], async ({ open, show, frames, hidden }) => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useFilesViewTabsStore } = await import('@/stores/useFilesViewTabsStore');
  const opened: HTMLIFrameElement[] = [];
  for (const name of ['a', 'b', 'c', 'd']) {
    await show(name);
    await open(name, 'plan.drawio');
    const added = frames().find((frame) => !opened.includes(frame));
    if (!added) throw new Error(`no diagram in ${name}`);
    opened.push(added);
  }
  expect(frames()).toEqual(opened.slice(1));
  expect(frames().map(hidden)).toEqual([true, true, false]);

  await act(async () => useUIStore.getState().openContextFileAtLine(folder('d'), `${folder('d')}/notes.txt`, 1));
  await show('d');
  expect(useFilesViewTabsStore.getState().byRoot[folder('b')]?.openPaths).toEqual(['/chats/b/plan.drawio']);

  await show('b');
  expect(frames()[0]).toBe(opened[1]);
  expect(hidden(opened[1])).toBe(false);
}), 60_000);
