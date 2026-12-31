import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { gitIdentityProfileSchema, type GitIdentityProfile } from '@/lib/api/git-identity';
import { useGitIdentitiesStore } from '@/stores/useGitIdentitiesStore';

const work = { id: 'work', name: 'Work', userName: 'Alice', userEmail: 'alice@example.com', transport: 'system' as const };

let dom: Window;
let root: Root | undefined;
let restoreFetch = () => {};
const writes: GitIdentityProfile[] = [];
const globals = new Map<string, PropertyDescriptor | undefined>();

beforeEach(() => {
  dom = new Window({ url: 'http://localhost/' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator,
    HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, HTMLInputElement: dom.HTMLInputElement,
    DocumentFragment: dom.DocumentFragment, MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent, Event: dom.Event, CustomEvent: dom.CustomEvent,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(values)) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  writes.length = 0;
  registerRuntimeAPIs(null);
  useGitIdentitiesStore.setState({ profiles: [work], globalIdentity: null });
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.pathname === '/api/source-control/instances') return Response.json({ instances: [] });
    if (url.pathname === '/api/git/identities/work' && method === 'PUT') {
      const body = gitIdentityProfileSchema.parse(JSON.parse(String(init?.body)));
      writes.push(body);
      return Response.json(body);
    }
    throw new Error(`Unexpected request: ${method} ${url.pathname}`);
  });
  restoreFetch = () => fetch.mockRestore();
});

afterEach(async () => {
  const mountedRoot = root;
  if (mountedRoot) await act(async () => { mountedRoot.unmount(); });
  root = undefined;
  restoreFetch();
  await dom.happyDOM.close();
  for (const [key, value] of globals) {
    if (value) Object.defineProperty(globalThis, key, value);
    else Reflect.deleteProperty(globalThis, key);
  }
  globals.clear();
});

const field = (label: string) => {
  const input = document.querySelector<HTMLInputElement>(`[role="dialog"] input[aria-label="${label}"]`);
  if (!input) throw new Error(`Missing field: ${label}`);
  return input;
};

const clickSave = async () => {
  const save = [...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent?.trim() === 'Save');
  if (!(save instanceof HTMLElement)) throw new Error('Missing Save button');
  await act(async () => { save.click(); });
};

const renderEditor = async () => {
  const { createRoot } = await import('react-dom/client');
  const { createWebAPIs } = await import('../../../../browser/src/api/index');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { I18nProvider } = await import('@/lib/i18n');
  const { GitIdentityEditorDialog } = await import('./GitIdentityEditorDialog');
  let setOpen: (open: boolean) => void = () => {};
  const Page = () => {
    const [open, setOpenState] = React.useState(false);
    setOpen = setOpenState;
    return <GitIdentityEditorDialog open={open} onOpenChange={setOpenState} profileId="work" />;
  };
  const host = document.createElement('div');
  document.body.append(host);
  const mountedRoot = createRoot(host);
  root = mountedRoot;
  await act(async () => {
    mountedRoot.render(<RuntimeAPIContext.Provider value={createWebAPIs()}><I18nProvider><Page /></I18nProvider></RuntimeAPIContext.Provider>);
  });
  return async () => act(async () => { setOpen(true); });
};

test('reopening an identity after Save shows the saved values, and Save keeps them', async () => {
  const openEditor = await renderEditor();
  await openEditor();
  expect(field('User name').value).toBe('Alice');
  await act(async () => {
    const input = field('User name');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Alice Smith');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clickSave();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(writes.at(-1)?.userName).toBe('Alice Smith');

  await openEditor();
  expect(field('User name').value).toBe('Alice Smith');
  await clickSave();
  expect(writes.at(-1)?.userName).toBe('Alice Smith');
});

test('a store update while the editor is open leaves the account it opened with', async () => {
  const account = { provider: 'github', instance: 'github.com', accountId: 'alice' };
  useGitIdentitiesStore.setState({ profiles: [{ ...work, account }] });
  const openEditor = await renderEditor();
  await openEditor();
  await act(async () => {
    useGitIdentitiesStore.setState({ profiles: [{ ...work, account: { ...account, accountId: 'bob' } }] });
  });
  await clickSave();
  expect(writes.at(-1)?.account).toEqual(account);
});
