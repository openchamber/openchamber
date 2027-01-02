import { expect, mock, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { createTestRuntimeAPIs } from '@/contexts/testing/appContexts';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { I18nProvider } from '@/lib/i18n';
import { useProjectsStore } from '@/stores/useProjectsStore';
import * as actualDialog from '@/components/ui/dialog';

const passthrough = ({ children }: React.PropsWithChildren) => <div>{children}</div>;
mock.module('@/components/ui/dialog', () => ({
  ...actualDialog, Dialog: passthrough, DialogContent: passthrough, DialogTitle: passthrough, DialogDescription: passthrough,
}));
const { DirectoryExplorerDialog } = await import('./DirectoryExplorerDialog');

const FILE_IDS = new Map([['/home/me', '1:1'], ['/home/me/app', '1:10'], ['/home/me/App', '1:11']]);
const statsRequest = z.object({ paths: z.array(z.string()) });

const answer = async (url: URL, init: RequestInit | undefined): Promise<Response> => {
  if (url.pathname.endsWith('/fs/home')) return Response.json({ home: '/home/me' });
  if (url.pathname.endsWith('/fs/list')) {
    return Response.json({ path: '/home/me', entries: ['app', 'App'].map((name) => ({ name, path: `/home/me/${name}`, isDirectory: true })) });
  }
  if (url.pathname.endsWith('/fs/directory-stats')) {
    const { paths } = statsRequest.parse(JSON.parse(String(init?.body)));
    return Response.json({ results: paths.map((path) => {
      const fileId = FILE_IDS.get(path.replace(/(.)\/+$/, '$1'));
      return fileId ? { path, isDirectory: true, realPath: path.replace(/(.)\/+$/, '$1'), fileId } : { path, isDirectory: false, reason: 'not-found' };
    }) });
  }
  return Response.json({}, { status: 404 });
};

test('a folder that differs from an added one only in case can be added where both exist', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Node: dom.Node,
    Event: dom.Event,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const fetchStub = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(async (input: string | URL | Request, init?: RequestInit) => (
    answer(new URL(input instanceof Request ? input.url : String(input), 'http://localhost/'), init)
  ), { preconnect: () => {} }));
  Object.assign(globalThis, globals);
  useProjectsStore.setState({ projects: [{ id: 'app', path: '/home/me/app' }] });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  // SAFETY: the folder view reads only the runtime descriptor; the Git surfaces stay idle here.
  const apis = createTestRuntimeAPIs();
  Object.defineProperty(apis, 'git', { value: {} });
  Object.defineProperty(apis, 'sourceControl', { value: {} });
  const rowText = (name: string) => [...dom.document.querySelectorAll('span[dir="auto"]')]
    .find((element) => element.textContent === name)?.parentElement?.textContent ?? '';
  try {
    await act(async () => root.render(
      <RuntimeAPIContext.Provider value={apis}>
        <I18nProvider>
          <ThemeSystemProvider>
            <DirectoryExplorerDialog open onOpenChange={() => {}} />
          </ThemeSystemProvider>
        </I18nProvider>
      </RuntimeAPIContext.Provider>,
    ));
    for (let turn = 0; turn < 200 && !rowText('App'); turn += 1) {
      await act(async () => { await new Promise((resolve) => { dom.setTimeout(resolve, 5); }); });
    }
    expect(rowText('app')).toBe('appAdded');
    expect(rowText('App')).toBe('AppAdd');
  } finally {
    fetchStub.mockRestore();
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
