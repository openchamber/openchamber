import { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { FilesystemError } from '@/lib/api/files-errors';

test('New File sends one create per submit, however often Enter is pressed while it is pending', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const { createRoot } = await import('react-dom/client');
  const { useFileOperations } = await import('./useFileOperations');
  const { createWebAPIs } = await import('../../../../../../web/src/api/index');

  const created: string[] = [];
  const answers: Array<{ resolve: () => void; reject: (error: unknown) => void }> = [];
  const files = {
    ...createWebAPIs().files,
    createFile: (path: string) => {
      created.push(path);
      return new Promise<{ success: boolean; path: string }>((resolve, reject) => {
        answers.push({ resolve: () => resolve({ success: true, path }), reject });
      });
    },
  };
  const noop = () => {};
  let ops: ReturnType<typeof useFileOperations> | undefined;
  const Harness = () => {
    ops = useFileOperations({
      fileDirectory: { refreshDirectory: async () => {} },
      fileDocument: { setDesktopImageSrc: noop, setFileContent: noop, setFileError: noop, setLoadedFilePath: noop },
      layout: { setShowMobilePageContent: noop },
      scope: { panelRoot: '/repo', root: '/repo' },
      tabs: { removeOpenPathsByPrefix: noop, selectedFile: null, setSelectedPath: noop },
      files,
      isMobile: false,
      t: (key) => key,
    });
    return null;
  };
  const current = () => {
    if (!ops) throw new Error('Hook not rendered');
    return ops;
  };

  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<Harness />));
    await act(async () => {
      current().handleOpenDialog('createFile', { path: '/repo' });
    });
    await act(async () => {
      current().setDialogInputValue('notes.md');
    });

    await act(async () => {
      void current().handleDialogSubmit();
      void current().handleDialogSubmit();
    });
    expect(created).toEqual(['/repo/notes.md']);

    await act(async () => {
      answers[0]?.reject(new FilesystemError('File already exists', { reason: 'already-exists' }));
    });
    await act(async () => {
      void current().handleDialogSubmit();
    });
    expect(created).toEqual(['/repo/notes.md', '/repo/notes.md']);
    await act(async () => answers[1]?.resolve());
    expect(current().activeDialog).toBeNull();
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
