import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { FileEditorChange, GuestMessage } from '@openchamber/sdk';

plugin({ name: 'vite-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: `export default ${JSON.stringify(import.meta.resolve('@pierre/diffs/worker/worker.js'))};`, loader: 'js' }));
} });

const ROOT = '/repo';
const dom = new Window({ url: 'http://localhost', settings: { disableIframePageLoading: true } });
const domClasses = Object.fromEntries(Object.getOwnPropertyNames(dom)
  .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Document|DocumentFragment|ShadowRoot|Range|Selection|Text|Comment|NodeFilter|DOMParser|DOMRect)$/.test(name))
  .map((name) => [name, Object.getOwnPropertyDescriptor(dom, name)?.value]));
const globals = {
  ...domClasses,
  window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  sessionStorage: dom.sessionStorage, customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
  MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver, IntersectionObserver: dom.IntersectionObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  fetch: (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('/frame-grant')) return Promise.resolve(Response.json({ grant: 'grant', expiresAt: Date.now() + 600_000 }));
    if (url.includes('/auth/url-token')) return Promise.resolve(Response.json({ token: 'token', expiresAt: Date.now() + 600_000 }));
    return new Promise<Response>(() => {});
  },
};
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries(globals)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
for (const name of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth']) {
  Object.defineProperty(dom.HTMLElement.prototype, name, { configurable: true, get: () => 1200 });
}
afterAll(async () => {
  const { terminateWorkerPoolsForTests } = await import('@/contexts/DiffWorkerProvider');
  await terminateWorkerPoolsForTests();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const { createRoot } = await import('react-dom/client');
const { OpenCode } = await import('@opencode/client');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../browser/src/api/index');
const { SyncProvider } = await import('@/sync/sync-context');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useFilesViewTabsStore } = await import('@/stores/useFilesViewTabsStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { useGuestsStore } = await import('@/lib/guests/store');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { notifyFileTreeChanged } = await import('@/lib/fileTreeChanges');
const { SidebarFilesTree } = await import('@/components/layout/SidebarFilesTree');
const { MobileFilesSurface } = await import('@/apps/MobileFilesSurface');
const { FilesView } = await import('./FilesView');

const sdk = OpenCode.make({
  baseUrl: 'http://files.test',
  fetch: async (request) => (new URL(request instanceof Request ? request.url : request.toString()).pathname.endsWith('/event')
    ? new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } })
    : Response.json([])),
});
const web = createWebAPIs();
const disk = new Set<string>();
const listed: string[] = [];
const written: string[] = [];
const apis = {
  ...web,
  files: {
    ...web.files,
    listDirectory: async (directory: string) => {
      listed.push(directory);
      return {
        directory,
        entries: [...disk].filter((path) => path.slice(0, path.lastIndexOf('/')) === directory)
          .map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), path, isDirectory: false })),
      };
    },
    statFile: async (path: string) => ({ path, isFile: true, size: 1, mtimeMs: 1 }),
    readFile: async (path: string) => ({ path, content: 'text' }),
    writeFile: async (path: string) => {
      written.push(path);
      return { success: true, path };
    },
    rename: async (from: string, to: string) => {
      disk.delete(from);
      disk.add(to);
      return { success: true, path: to };
    },
    delete: async (path: string) => {
      disk.delete(path);
      return { success: true };
    },
  },
};

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const until = async (what: string, ready: () => boolean) => {
  for (let round = 0; round < 400; round += 1) {
    if (ready()) return;
    await act(async () => { jest.advanceTimersByTime(20); });
  }
  throw new Error(`Timed out waiting for ${what}`);
};
const withView = async (open: string[], view: React.ReactNode, body: (container: HTMLElement) => Promise<void>, more: string[] = []) => {
  disk.clear();
  for (const path of [`${ROOT}/a.zip`, `${ROOT}/b.zip`, ...more]) disk.add(path);
  useDirectoryStore.setState({ currentDirectory: ROOT });
  useUIStore.setState({ contextPanelByDirectory: {} });
  useFilesViewTabsStore.setState({ byRoot: {} });
  for (const path of open) {
    useUIStore.getState().openContextFile(ROOT, path);
    useFilesViewTabsStore.getState().setSelectedPath(ROOT, path, { allowOutsideRoot: true });
  }
  useUIStore.getState().setPendingFileFocusPath(null);
  listed.length = 0;
  written.length = 0;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={ROOT}>
        <I18nProvider><ThemeSystemProvider><RuntimeAPIContext.Provider value={apis}>{view}</RuntimeAPIContext.Provider></ThemeSystemProvider></I18nProvider>
      </SyncProvider>,
    ));
    await body(container);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
};
const desktop = <><FilesView /><section data-tree=""><SidebarFilesTree /></section></>;

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role=menuitem]')];
const labels = () => menuItems().map((item) => item.textContent?.trim());
const openFileMenu = async (container: HTMLElement) => {
  await until('the open file toolbar', () => container.querySelector('[data-toolbar-more] button') !== null);
  await act(async () => container.querySelector<HTMLElement>('[data-toolbar-more] button')?.click());
  await until('the menu', () => labels().includes('Copy Path'));
};
const choose = async (label: string) => {
  await act(async () => menuItems().find((item) => item.textContent?.trim() === label)?.click());
  await until(`the ${label} dialog`, () => document.querySelector('[role=dialog]') !== null);
};
const confirm = async () => {
  const buttons = [...document.querySelectorAll<HTMLElement>('[role=dialog] button')];
  const submit = buttons.find((button) => /^(?:Confirm|Delete)$/.test(button.textContent?.trim() ?? ''));
  if (!submit) throw new Error(`No confirm button among ${buttons.map((button) => button.textContent).join(', ')}`);
  await act(async () => submit.click());
};
const typeName = async (name: string) => {
  const input = document.querySelector<HTMLInputElement>('[role=dialog] input');
  if (!input) throw new Error('No name field');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, name);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const treeRows = (container: HTMLElement) => [...container.querySelectorAll('[data-tree] [data-file-tree-path]')]
  .map((row) => row.getAttribute('data-file-tree-path'));

test('renaming and deleting from the open file\'s menu re-lists the folder in the sidebar tree', async () => {
  await withView([`${ROOT}/a.zip`], desktop, async (container) => {
    await until('the tree', () => treeRows(container).length === 2);
    listed.length = 0;

    await openFileMenu(container);
    await choose('Rename');
    await typeName('c.zip');
    await confirm();
    await until('the new name in the tree', () => treeRows(container).join() === `${ROOT}/b.zip,${ROOT}/c.zip`);
    expect(listed).toEqual([ROOT]);

    await openFileMenu(container);
    await choose('Delete');
    await confirm();
    await until('the tree without the deleted file', () => treeRows(container).join() === `${ROOT}/b.zip`);
    expect(listed).toEqual([ROOT, ROOT]);
  });
});

test('deleting an open file from the sidebar tree closes its tab', async () => {
  await withView([`${ROOT}/b.zip`, `${ROOT}/a.zip`], desktop, async (container) => {
    await until('the tree', () => treeRows(container).length === 2);
    const row = container.querySelector(`[data-file-tree-path="${ROOT}/a.zip"]`);
    await act(async () => row?.querySelector<HTMLElement>('button[aria-label="More actions"]')?.click());
    await until('the row menu', () => labels().includes('Delete'));
    await choose('Delete');
    await confirm();
    await until('the closed tab', () => useUIStore.getState().contextPanelByDirectory[ROOT]?.tabs.length === 1);
    expect(useUIStore.getState().contextPanelByDirectory[ROOT]?.tabs[0]?.targetPath).toBe(`${ROOT}/b.zip`);
    expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.selectedPath).toBe(`${ROOT}/b.zip`);
  });
});

test('a rename from the open file\'s menu re-lists a folder too large to follow the agent\'s changes', async () => {
  const many = Array.from({ length: 1000 }, (_, index) => `${ROOT}/z${index}.zip`);
  await withView([`${ROOT}/a.zip`], desktop, async (container) => {
    await until('the tree', () => treeRows(container).includes(`${ROOT}/a.zip`));
    listed.length = 0;
    notifyFileTreeChanged({ directory: ROOT, paths: [`${ROOT}/new.zip`] });
    await act(async () => { jest.advanceTimersByTime(3000); });
    expect(listed).toEqual([]);

    await openFileMenu(container);
    await choose('Rename');
    await typeName('c.zip');
    await confirm();
    await until('the new name in the tree', () => treeRows(container).includes(`${ROOT}/c.zip`));
    expect(treeRows(container)).not.toContain(`${ROOT}/a.zip`);
    expect(listed).toEqual([ROOT]);
  }, many);
});

test('deleting an edited canvas file from the sidebar tree leaves the next file saved and unwritten', async () => {
  const canvas = `${ROOT}/a.canvas`;
  const next = `${ROOT}/b.txt`;
  useUIStore.setState({ autoSaveEnabled: true });
  try {
    await withView([next, canvas], desktop, async (container) => {
      await act(async () => useGuestsStore.setState({ status: 'ready', runtimeKey: getRuntimeKey(), guests: [{
        id: 'canvas', name: 'Canvas', icon: 'apps', source: 'path', capabilities: { requested: [], granted: [] },
        fileEditors: [{ id: 'editor', title: 'Canvas', match: ['*.canvas'], entry: 'editor/index.html' }],
      }] }));
      await until('the canvas frame', () => container.querySelector('iframe') !== null);
      const frame = container.querySelector('iframe');
      if (!frame) throw new Error('No canvas frame');
      const source = new Window();
      Object.defineProperty(frame, 'contentWindow', { configurable: true, value: source });
      const send = (message: Pick<GuestMessage, 'type'> & { payload?: FileEditorChange }) => act(async () => {
        window.dispatchEvent(Object.assign(new Event('message'), { source, data: { channel: 'openchamber.sdk', v: 1, ...message }, ports: [] }));
      });
      await act(async () => { frame.dispatchEvent(new Event('load')); });
      await send({ type: 'hello' });
      await send({ type: 'file-change', payload: { dirty: true, edited: true } });

      await until('the tree', () => treeRows(container).includes(canvas));
      await act(async () => container.querySelector(`[data-file-tree-path="${canvas}"]`)?.querySelector<HTMLElement>('button[aria-label="More actions"]')?.click());
      await until('the row menu', () => labels().includes('Delete'));
      await choose('Delete');
      await confirm();
      await until('the next file', () => useFilesViewTabsStore.getState().byRoot[ROOT]?.selectedPath === next && container.querySelector('iframe') === null);
      for (let round = 0; round < 5; round += 1) await act(async () => { jest.advanceTimersByTime(1000); });
      expect(written).toEqual([]);
      await act(async () => { window.dispatchEvent(new Event('openchamber:close-tab')); });
      expect(document.querySelector('[role=dialog]')).toBeNull();
      void source.happyDOM.close();
    }, [canvas, next]);
  } finally {
    useUIStore.setState({ autoSaveEnabled: false });
    useGuestsStore.setState({ guests: [] });
  }
});

test('a file outside the workspace has no Rename or Delete in its menu', async () => {
  await withView(['/elsewhere/x.zip'], desktop, async (container) => {
    await openFileMenu(container);
    expect(labels()).toContain('Copy Path');
    expect(labels()).not.toContain('Rename');
    expect(labels()).not.toContain('Delete');
  });
});

test('on the phone a rename updates the header and a delete returns to the folder', async () => {
  await withView([], <MobileFilesSurface />, async (container) => {
    const fileRow = (name: string) => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes(name));
    await until('the folder', () => fileRow('a.zip') !== undefined);
    await act(async () => fileRow('a.zip')?.click());
    await until('the file header', () => container.querySelector('h2')?.textContent === 'a.zip');

    await openFileMenu(container);
    await choose('Rename');
    await typeName('c.zip');
    await confirm();
    await until('the new header', () => container.querySelector('h2')?.textContent === 'c.zip');

    await openFileMenu(container);
    await choose('Delete');
    await confirm();
    await until('the folder again', () => container.querySelector('h2') === null && fileRow('b.zip') !== undefined);
    expect(fileRow('c.zip')).toBeUndefined();
  });
});
