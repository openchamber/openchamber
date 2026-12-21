import { expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';

type IdentityAnswer = { identity: unknown; sharedWith: string[] };

const renderFor = async (answer: IdentityAnswer) => {
  const browser = new Window({ url: 'http://localhost' });
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator,
    localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
    fetch: async () => Response.json(answer),
    HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node,
    Event: browser.Event, CustomEvent: browser.CustomEvent, getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.append(host);
  const { createRoot } = await import('react-dom/client');
  const { ProjectRepositorySection } = await import('./ProjectRepositorySection');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<I18nProvider><ProjectRepositorySection projectRef={{ id: 'p1', path: '/work/app' }} /></I18nProvider>));
    for (let tick = 0; tick < 20; tick += 1) await act(async () => { await Promise.resolve(); });
    return host.textContent ?? '';
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.close();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
};

const gitIdentity = { kind: 'git', id: 'git_1', remote: { name: 'origin', url: 'github.com/acme/app' }, subpath: '' };

test('a project recognized by its remote shows nothing, whichever remote was taken', async () => {
  expect(await renderFor({ identity: gitIdentity, sharedWith: [] })).toBe('');
  expect(await renderFor({ identity: { ...gitIdentity, upstream: 'github.com/other/app' }, sharedWith: [] })).toBe('');
});

test('a folder without a usable remote shows nothing', async () => {
  expect(await renderFor({ identity: { kind: 'path', id: 'path_1' }, sharedWith: [] })).toBe('');
  expect(await renderFor({ identity: null, sharedWith: [] })).toBe('');
});

test('a checkout that shares its data with another project in the list says so', async () => {
  const text = await renderFor({ identity: gitIdentity, sharedWith: ['/work/app-second'] });
  expect(text).toContain('Shared with other checkouts');
  expect(text).toContain('/work/app-second');
  expect(text).not.toContain('github.com/acme/app');
});
