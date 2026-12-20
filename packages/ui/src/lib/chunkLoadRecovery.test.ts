import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { importAtStartup, importWithChunkRecovery, startApp, lazyWithChunkRecovery, subscribePartLoadFailed } from './chunkLoadRecovery';

const missingChunk = () => new Error('Failed to fetch dynamically imported module: http://localhost/assets/FilesView-old.js');

const rejectionOf = (promise: Promise<unknown>): Promise<Error | null> => promise.then(() => null, (error: Error) => error);

describe('chunk load recovery', () => {
  let windowInstance: Window;
  let reloads: number;
  let notices: number;
  let noticed: Promise<void>;
  let unsubscribe: () => void;

  beforeEach(() => {
    windowInstance = new Window({ url: 'http://localhost/' });
    reloads = 0;
    windowInstance.location.reload = () => { reloads += 1; };
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      navigator: windowInstance.navigator,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    notices = 0;
    noticed = new Promise((resolve) => {
      unsubscribe = subscribePartLoadFailed(() => {
        notices += 1;
        resolve();
      });
    });
  });

  afterEach(() => {
    unsubscribe();
    windowInstance.close();
  });

  test('keeps the VS Code webview as it is: the import error reaches the caller, with no notice', async () => {
    Object.assign(windowInstance, { __VSCODE_CONFIG__: { workspaceFolder: 'C:/repo', workspaceFolders: [] } });
    const failure = missingChunk();
    let attempts = 0;

    const caught = await rejectionOf(importWithChunkRecovery(async () => {
      attempts += 1;
      throw failure;
    }));

    expect(caught).toBe(failure);
    expect(attempts).toBe(2);
    expect(notices).toBe(0);
    expect(reloads).toBe(0);
  });

  test('shows the notice and never reloads the page when an import still fails after its retry', async () => {
    const failure = missingChunk();

    const caught = await rejectionOf(importWithChunkRecovery(async () => {
      throw failure;
    }));

    expect(caught).toBe(failure);
    expect(notices).toBe(1);
    expect(reloads).toBe(0);
  });

  test('a lazy part whose file is gone renders nothing and leaves the rest of the screen in place', async () => {
    const Part = lazyWithChunkRecovery(async (): Promise<{ default: React.FC }> => {
      throw missingChunk();
    });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => root.render(
      React.createElement('main', null,
        React.createElement('p', null, 'Unsaved draft'),
        React.createElement(React.Suspense, { fallback: 'Loading' }, React.createElement(Part)),
      ),
    ));
    expect(host.textContent).toBe('Unsaved draftLoading');
    await act(async () => {
      await noticed;
    });
    await act(async () => {});

    expect(host.textContent).toBe('Unsaved draft');
    expect(notices).toBe(1);
    expect(reloads).toBe(0);
    await act(async () => root.unmount());
  });

  test('a startup import whose file is gone replaces the blank page with a Reload button and does not reload', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);

    const caught = await rejectionOf(importAtStartup(async () => {
      throw missingChunk();
    }));

    expect(caught).not.toBeNull();
    expect(root.querySelector('p')?.textContent).toBe("OpenChamber didn't load");
    const reload = root.querySelector('button');
    expect(reload?.textContent).toBe('Reload');
    expect(reloads).toBe(0);
    reload?.click();
    expect(reloads).toBe(1);
  });

  test('a failed start is logged once and leaves no unhandled rejection', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    let reported: () => void = () => {};
    const loggedOnce = new Promise<void>((resolve) => { reported = resolve; });
    const logged = spyOn(console, 'error').mockImplementation(() => { reported(); });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', onUnhandled);

    try {
      startApp(() => importAtStartup(async () => {
        throw missingChunk();
      }));
      await loggedOnce;
      await new Promise((resolve) => setImmediate(resolve));

      expect(root.querySelector('p')?.textContent).toBe("OpenChamber didn't load");
      expect(logged).toHaveBeenCalledTimes(1);
      expect(String(logged.mock.calls[0]?.[0])).toBe('[startup] OpenChamber did not load:');
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      logged.mockRestore();
    }
  });
});
