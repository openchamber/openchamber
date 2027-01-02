import React, { act } from 'react';
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Root } from 'react-dom/client';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { SyncRuntime } from '@/sync/sync-runtime-context';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;
let saved: unknown[];

const field = <T extends HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`No ${selector}`);
  return found;
};
const enter = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

beforeAll(async () => {
  const missing = Object.entries(Object.getOwnPropertyDescriptors(dom))
    .filter(([name]) => !(name in globalThis) && /^[A-Za-z]/.test(name))
    .map(([name, descriptor]): [string, unknown] => [name, descriptor.get ? descriptor.get.call(dom) : descriptor.value]);
  for (const [name, value] of [...missing, ...Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async () => new Response(null, { status: 404 }),
  })]) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const [{ createRoot }, { I18nProvider }, { ThemeSystemProvider }, { MobileProjectEditSurface }, { useProjectsStore }, { SyncRuntimeContext }, { ChildStoreManager }, { RuntimeAPIContext }] = await Promise.all([
    import('react-dom/client'), import('@/lib/i18n'), import('@/contexts/ThemeSystemContext'), import('./MobileProjectEditSurface'), import('@/stores/useProjectsStore'),
    import('@/sync/sync-runtime-context'), import('@/sync/child-store'), import('@/contexts/runtimeAPIContext'),
  ]);
  saved = [];
  spyOn(useProjectsStore.getState(), 'updateProjectMeta').mockImplementation((id, meta) => { saved.push({ id, ...meta }); });
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  // SAFETY: the project editor calls no runtime API for a folder without Git.
  const apis = {} as RuntimeAPIs;
  const { SessionMessageLoader } = await import('@/sync/session-message-loader');
  const { opencodeClient } = await import('@/lib/opencode/client');
  const { OpenCode } = await import('@opencode/client');
  const sdk = OpenCode.make({ baseUrl: 'http://localhost', fetch: globalThis.fetch });
  const childStores = new ChildStoreManager();
  const runtime: SyncRuntime = {
    runtimeKey: 'server-test',
    childStores,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey: 'server-test' }),
    sdk,
    currentDirectory: { get: () => '/work/site', subscribe: () => () => undefined },
  };
  await act(async () => root.render(
    <I18nProvider>
      <ThemeSystemProvider>
        <RuntimeAPIContext.Provider value={apis}><SyncRuntimeContext.Provider value={runtime}>
          <MobileProjectEditSurface open project={{ id: 'p1', label: 'Site', path: '/work/site', color: '#e5484d' }} onClose={() => {}} />
        </SyncRuntimeContext.Provider></RuntimeAPIContext.Provider>
      </ThemeSystemProvider>
    </I18nProvider>,
  ));
});

afterAll(async () => {
  await act(async () => root.unmount());
  await dom.happyDOM.close();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

test('a project takes a custom color on the phone, picked or typed, and Save keeps it', async () => {
  // The surface mounts its content once it has slid in.
  while (!document.querySelector('input:not([type])')) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  }
  // iOS opens the system picker only from a tap on the color input itself.
  const picker = field<HTMLInputElement>('[aria-label="Custom color"]');
  expect(picker.type).toBe('color');
  await enter(picker, '#123456');
  const hex = field<HTMLInputElement>('input[placeholder="#RRGGBB"]');
  expect(hex.value).toBe('#123456');

  // Save is tapped with the field still focused.
  await enter(hex, '#ABCDEF');
  await act(async () => field('button[aria-label="Save"]').click());
  expect(saved).toEqual([{ id: 'p1', label: 'Site', icon: null, color: '#abcdef', iconBackground: '#abcdef' }]);
});
