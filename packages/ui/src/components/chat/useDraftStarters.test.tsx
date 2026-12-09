import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

import type { UseDraftStartersResult } from './useDraftStarters';

let useDraftStarters: typeof import('./useDraftStarters')['useDraftStarters'];
let I18nProvider: typeof import('@/lib/i18n')['I18nProvider'];
let SyncProvider: typeof import('@/sync/sync-context')['SyncProvider'];
let dom: Window;
let root: Root;
let host: HTMLDivElement;
let restoreStores: Array<() => void>;
let restoreFetch: () => void;
const globals = new Map<string, PropertyDescriptor | undefined>();
const directory = '/draft-starters-test';
const sdk = OpenCode.make({ baseUrl: 'http://draft-starters.test', fetch: () => new Promise<Response>(() => undefined) });

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    Event: dom.Event, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(values)) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  // Keep bootstrap requests pending; the stores below hold the data under test.
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(() => undefined));
  restoreFetch = () => fetch.mockRestore();
  ({ I18nProvider } = await import('@/lib/i18n'));
  ({ SyncProvider } = await import('@/sync/sync-context'));
  ({ useDraftStarters } = await import('./useDraftStarters'));
  const { useCommandsStore } = await import('@/stores/useCommandsStore');
  const { useSkillsStore } = await import('@/stores/useSkillsStore');
  const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  const priorCommands = useCommandsStore.getState();
  const priorSkills = useSkillsStore.getState();
  const priorDirectory = useDirectoryStore.getState();
  const priorUI = useUIStore.getState();
  restoreStores = [
    () => useCommandsStore.setState(priorCommands),
    () => useSkillsStore.setState(priorSkills),
    () => useDirectoryStore.setState(priorDirectory),
    () => useUIStore.setState(priorUI),
  ];
  useDirectoryStore.setState({ currentDirectory: directory });
  useCommandsStore.setState({ loadCommands: async () => true });
  useSkillsStore.setState({ skillsByDirectory: { [directory]: [] }, loadSkills: async () => true });
  host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  restoreStores.forEach((restore) => restore());
  restoreFetch();
  host.remove();
  await dom.happyDOM.close();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
});

async function mount() {
  let latest: UseDraftStartersResult | null = null;
  function Probe() {
    latest = useDraftStarters();
    return null;
  }
  await act(async () => root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider><Probe /></I18nProvider></SyncProvider>));
  const goal = () => {
    const result: UseDraftStartersResult | null = latest;
    if (!result) throw new Error('Missing starters');
    return {
      pinnable: result.pinnable.filter((item) => item.name === 'goal').map((item) => item.scope),
      pinned: result.global.filter((item) => item.ref.name === 'goal').map((item) => item.submitText),
    };
  };
  return { goal };
}

test('OpenCode\'s own /goal is pinnable only while Goal Mode is off, and a pinned one follows the setting', async () => {
  const { useCommandsStore } = await import('@/stores/useCommandsStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  useUIStore.setState({ sessionGoalEnabled: true, globalDraftStarters: [] });
  useCommandsStore.setState({ commandsByDirectory: { [directory]: [{ name: 'goal', fromOpenCode: true }] } });
  const { goal } = await mount();
  expect(goal().pinnable).toEqual([]);

  await act(async () => useUIStore.setState({ sessionGoalEnabled: false }));
  expect(goal().pinnable).toEqual(['user']);

  await act(async () => useUIStore.setState({ globalDraftStarters: [{ type: 'command', name: 'goal' }] }));
  expect(goal().pinned).toEqual(['/goal']);

  await act(async () => useUIStore.setState({ sessionGoalEnabled: true }));
  expect(goal().pinned).toEqual([]);
});

test('user and project goal commands stay pinnable with Goal Mode on', async () => {
  const { useCommandsStore } = await import('@/stores/useCommandsStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  useUIStore.setState({ sessionGoalEnabled: true, globalDraftStarters: [] });
  useCommandsStore.setState({ commandsByDirectory: { [directory]: [{ name: 'goal', scope: 'user' }] } });
  const { goal } = await mount();
  expect(goal().pinnable).toEqual(['user']);

  await act(async () => useCommandsStore.setState({ commandsByDirectory: { [directory]: [{ name: 'goal', scope: 'project' }] } }));
  expect(goal().pinnable).toEqual(['project']);
});
