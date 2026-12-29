import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { SyncProvider } from '@/sync/sync-context';
import { FilesystemError } from '@/lib/api/files-errors';
import { useUIStore } from '@/stores/useUIStore';
import { openStaticToolFile } from '@/components/chat/message/parts/staticToolDetails';

const installDom = () => {
  const win = new Window({ url: 'http://localhost' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator, location: win.location,
    localStorage: win.localStorage, sessionStorage: win.sessionStorage,
    customElements: win.customElements, CSSStyleSheet: win.CSSStyleSheet,
    MutationObserver: win.MutationObserver, ResizeObserver: win.ResizeObserver,
    IntersectionObserver: win.IntersectionObserver,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  // Stores and Base UI reach for many DOM classes; take every element and event class the window has.
  const domClasses = Object.fromEntries(Object.getOwnPropertyNames(win)
    .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Document|DocumentFragment|ShadowRoot|Range|Selection|Text|Comment|NodeFilter|DOMParser|DOMRect)$/.test(name))
    .map((name) => [name, Object.getOwnPropertyDescriptor(win, name)?.value]));
  const values = { ...domClasses, ...globals };
  const previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  const originalFetch = globalThis.fetch;
  // Background store syncs (home directory, sessions) stay unanswered; the listing is stubbed below.
  globalThis.fetch = Object.assign(async () => new Promise<Response>(() => {}), originalFetch);
  const container = document.createElement('div');
  document.body.appendChild(container);
  return { container, restore: () => {
    globalThis.fetch = originalFetch;
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    void win.happyDOM.close();
  } };
};

const ROOT_DIRECTORY = '/repo';

// The surface reads the effective directory through the sync runtime; an empty bootstrap is enough.
const SYNC_SDK = OpenCode.make({
  baseUrl: 'http://opencode.test',
  fetch: async () => new Response('[]', { headers: { 'content-type': 'application/json' } }),
});

describe('mobile Files row menus', () => {
  let root: Root;
  let dom: ReturnType<typeof installDom>;

  beforeEach(() => {
    dom = installDom();
    root = createRoot(dom.container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    dom.restore();
  });

  test('long-pressing a second file row replaces the first row menu instead of stacking', async () => {
    const { I18nProvider } = await import('@/lib/i18n');
    const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
    const { createWebAPIs } = await import('../../../web/src/api/index');
    const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
    const { MobileFilesSurface } = await import('./MobileFilesSurface');

    useDirectoryStore.setState({ currentDirectory: ROOT_DIRECTORY });
    const webApis = createWebAPIs();
    const apis = {
      ...webApis,
      files: {
        ...webApis.files,
        listDirectory: async (directory: string) => ({
          directory,
          entries: [
            { name: 'alpha.ts', path: `${ROOT_DIRECTORY}/alpha.ts`, isDirectory: false, size: 10 },
            { name: 'beta.ts', path: `${ROOT_DIRECTORY}/beta.ts`, isDirectory: false, size: 20 },
          ],
        }),
      },
    };

    await act(async () => {
      root.render(
        <SyncProvider sdk={SYNC_SDK} directory={ROOT_DIRECTORY}>
          <I18nProvider>
            <RuntimeAPIContext.Provider value={apis}>
              <MobileFilesSurface />
            </RuntimeAPIContext.Provider>
          </I18nProvider>
        </SyncProvider>,
      );
    });
    // The directory listing resolves asynchronously; flush until both rows render.
    for (let round = 0; round < 50 && !document.body.textContent?.includes('beta.ts'); round += 1) {
      await act(async () => {});
    }

    const row = (name: string): Element => {
      const button = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes(name));
      if (!button) throw new Error(`row ${name} is not rendered`);
      return button;
    };
    const longPress = async (name: string) => {
      await act(async () => {
        row(name).dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, button: 2, clientX: 20, clientY: 20 }));
      });
    };
    const openMenus = () => document.querySelectorAll('[role="menu"]');
    const visibleActions = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);

    await longPress('alpha.ts');
    expect(openMenus().length).toBe(1);
    expect(visibleActions()).toEqual(['Copy Path']);

    await longPress('beta.ts');
    expect(openMenus().length).toBe(1);
    expect(visibleActions()).toEqual(['Copy Path']);
  });

  test('a read directory opens its browser listing without mounting a file preview', async () => {
    const { I18nProvider } = await import('@/lib/i18n');
    const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
    const { createWebAPIs } = await import('../../../web/src/api/index');
    const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
    const { MobileFilesSurface } = await import('./MobileFilesSurface');

    useDirectoryStore.setState({ currentDirectory: ROOT_DIRECTORY });
    useUIStore.setState({ pendingDirectoryReveal: null, pendingFileFocusPath: null, pendingFileNavigation: null, contextPanelByDirectory: {} });
    const listed: string[] = [];
    let filesOpened = 0;
    const webApis = createWebAPIs();
    const apis = {
      ...webApis,
      files: {
        ...webApis.files,
        statFile: async () => { throw new FilesystemError('Specified path is not a file', { status: 400 }); },
        listDirectory: async (directory: string, options?: { respectGitignore?: boolean }) => {
          listed.push(directory);
          if (directory === `${ROOT_DIRECTORY}/dist`) {
            return { directory, entries: options?.respectGitignore ? [] : [{ name: 'bundle.js', path: `${directory}/bundle.js`, isDirectory: false }] };
          }
          return { directory, entries: directory === `${ROOT_DIRECTORY}/src`
            ? [{ name: 'index.ts', path: `${ROOT_DIRECTORY}/src/index.ts`, isDirectory: false }]
            : [{ name: 'src', path: `${ROOT_DIRECTORY}/src`, isDirectory: true }] };
        },
      },
    };

    await act(async () => {
      root.render(
        <SyncProvider sdk={SYNC_SDK} directory={ROOT_DIRECTORY}>
          <I18nProvider>
            <RuntimeAPIContext.Provider value={apis}>
              <MobileFilesSurface />
            </RuntimeAPIContext.Provider>
          </I18nProvider>
        </SyncProvider>,
      );
    });
    for (let round = 0; round < 50 && !document.body.textContent?.includes('src'); round += 1) {
      await act(async () => {});
    }
    const read = (path: string) => act(async () => {
      await openStaticToolFile(ROOT_DIRECTORY, apis, { openChanges: () => {}, openFiles: () => { filesOpened += 1; }, openSourceBoard: () => {}, openPlan: () => {}, openSharedPage: () => {} }, path);
    });
    await read('src');
    for (let round = 0; round < 50 && !document.body.textContent?.includes('index.ts'); round += 1) {
      await act(async () => {});
    }

    expect(filesOpened).toBe(1);
    expect(listed).toContain(`${ROOT_DIRECTORY}/src`);
    expect(document.body.textContent).toContain('index.ts');
    expect(useUIStore.getState().pendingFileFocusPath).toBeNull();
    expect(useUIStore.getState().pendingDirectoryReveal).toBeNull();

    await read('dist');
    for (let round = 0; round < 50 && !document.body.textContent?.includes('bundle.js'); round += 1) {
      await act(async () => {});
    }
    expect(document.body.textContent).toContain('bundle.js');
  });
});
