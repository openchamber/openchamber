import React, { act } from 'react';
import { afterAll, afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { FileManager } from '@/lib/api/files-api';
import type { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';

const dom = new Window({ url: 'http://localhost' });
const globals = {
  window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
  Event: dom.Event, CustomEvent: dom.CustomEvent, MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
};
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries(globals)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async () => new Promise<Response>(() => {}), globalThis.fetch);
const LOCAL_ORIGIN = 'http://127.0.0.1:51761';
const showDesktop = (apiBaseUrl: string, sshForwardApiUrl?: string) => Object.assign(dom, {
  __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
  __OPENCHAMBER_LOCAL_ORIGIN__: LOCAL_ORIGIN,
  __OPENCHAMBER_API_BASE_URL__: apiBaseUrl,
  __OPENCHAMBER_SSH_FORWARD_API_URL__: sshForwardApiUrl,
});
afterEach(() => {
  for (const name of ['__OPENCHAMBER_ELECTRON__', '__OPENCHAMBER_LOCAL_ORIGIN__', '__OPENCHAMBER_API_BASE_URL__', '__OPENCHAMBER_SSH_FORWARD_API_URL__']) {
    Reflect.deleteProperty(dom, name);
  }
});
afterAll(() => {
  globalThis.fetch = originalFetch;
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider, useI18n } = await import('@/lib/i18n');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../browser/src/api/index');
const { useFileReveal } = await import('./useFileReveal');

async function revealFor(directory: string, fileManager: FileManager | null, platform: ReturnType<typeof useRuntimeAPIs>['runtime']['platform'] = 'vscode') {
  const web = createWebAPIs();
  let reportManager!: () => void;
  const reported = new Promise<void>((resolve) => { reportManager = resolve; });
  const apis = {
    ...web,
    runtime: { ...web.runtime, platform },
    files: { ...web.files, getFileManager: () => reported.then(() => fileManager) },
  };
  let answer: { canReveal: boolean; label: string } | undefined;
  const Probe = () => {
    const { t } = useI18n();
    const { canReveal, revealLabelKey } = useFileReveal(directory);
    answer = { canReveal, label: t(revealLabelKey) };
    return null;
  };
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<I18nProvider><RuntimeAPIContext.Provider value={apis}><Probe /></RuntimeAPIContext.Provider></I18nProvider>); });
    expect(answer?.canReveal).toBe(false);
    await act(async () => { reportManager(); await reported; });
    return answer;
  } finally {
    await act(async () => { root.unmount(); });
  }
}

test('Reveal in Finder is offered once the server reports a file manager and its files are on this computer, and names that file manager', async () => {
  expect(await revealFor('/repo', 'finder')).toEqual({ canReveal: true, label: 'Reveal in Finder' });
  expect(await revealFor('/repo', 'explorer')).toEqual({ canReveal: true, label: 'Show in Explorer' });
});

test('Reveal in Finder is not offered when the server has no file manager, its files are on another machine, or the app runs in a browser', async () => {
  expect(await revealFor('/repo', null)).toEqual({ canReveal: false, label: 'Open in File Manager' });
  expect(await revealFor('/nodes/a1b2c3d4e5f6/repo', 'finder')).toEqual({ canReveal: false, label: 'Reveal in Finder' });
  expect(await revealFor('/repo', 'finder', 'web')).toEqual({ canReveal: false, label: 'Reveal in Finder' });
});

test('the desktop app offers Reveal in Finder on its own server', async () => {
  showDesktop(LOCAL_ORIGIN);
  expect(await revealFor('/repo', 'finder', 'web')).toEqual({ canReveal: true, label: 'Reveal in Finder' });
});

test('the desktop app does not offer Reveal in Finder when connected directly to another server', async () => {
  showDesktop('https://remote.example.test');
  expect(await revealFor('/repo', 'finder', 'web')).toEqual({ canReveal: false, label: 'Reveal in Finder' });
});

test('the desktop app does not offer Reveal in Finder on a server forwarded over SSH', async () => {
  const forwarded = 'http://127.0.0.1:52001';
  showDesktop(forwarded, forwarded);
  expect(await revealFor('/repo', 'finder', 'web')).toEqual({ canReveal: false, label: 'Reveal in Finder' });
});
