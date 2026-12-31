import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { RuntimeAPIs, TrackerListOptions } from '@/lib/api/types';
import type { TrackerReferenceFilter } from './referencePickerItems';
import type { ReferenceBrowser } from './useReferenceBrowser';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node, Text: browser.Text,
  HTMLInputElement: browser.HTMLInputElement, SVGElement: browser.SVGElement,
  Event: browser.Event, CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
});
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

const PROVIDER = 'ext-jira';
const SAVED = [{ id: 'f-1', name: 'My queue' }, { id: 'f-2', name: 'Reported by me' }];

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const flush = async () => {
  for (let i = 0; i < 12; i += 1) await act(async () => { await Promise.resolve(); });
};

const renders: ReferenceBrowser[] = [];
const current = (): ReferenceBrowser | undefined => renders.at(-1);

type SavedFilterFetch = (provider?: string, account?: string | null) => Promise<{ connected: boolean; filters: { id: string; name: string }[] }>;
const readySavedFilters: SavedFilterFetch = async () => ({ connected: true, filters: SAVED });

const setAccount = async (account: string) => {
  const { useTrackerAuthStore } = await import('@/stores/useTrackerAuthStore');
  await act(async () => {
    useTrackerAuthStore.setState({
      entries: { [PROVIDER]: { status: { connected: true, account: { id: account, name: 'Mona', current: true }, accounts: [] }, isLoading: false, hasChecked: true } },
    });
  });
  await flush();
};

const show = async (
  capabilities = { saved: true, people: true, priority: true },
  savedFilters: SavedFilterFetch = readySavedFilters,
  account = 'u-1',
) => {
  const [{ useReferenceBrowser }, { ReferenceBrowserSearch }, { I18nProvider }, { RuntimeAPIContext }, { createWebAPIs }, { useTrackerRegistry }, { useTrackerAuthStore }, { linearLikeTrackerDescriptor }] = await Promise.all([
    import('./useReferenceBrowser'),
    import('./ReferenceBrowser'),
    import('@/lib/i18n'),
    import('@/contexts/runtimeAPIContext'),
    import('../../../browser/src/api/index'),
    import('@/lib/trackers/registry'),
    import('@/stores/useTrackerAuthStore'),
    import('@/lib/trackers/descriptor.fixture'),
  ]);
  const base = linearLikeTrackerDescriptor();
  const descriptor = {
    ...base,
    id: PROVIDER,
    name: 'Jira',
    stateFilters: ['open', 'all', 'done'],
    capabilities: { ...base.capabilities, filters: capabilities },
  };
  const registry = { ordered: [descriptor], byId: new Map([[descriptor.id, descriptor]]), status: 'ready' as const, holdsList: true };
  useTrackerRegistry.setState(registry);
  Object.assign(useTrackerRegistry.getInitialState(), registry);
  useTrackerAuthStore.setState({
    entries: { [PROVIDER]: { status: { connected: true, account: { id: account, name: 'Mona', current: true }, accounts: [] }, isLoading: false, hasChecked: true } },
  });

  const baseAPIs = createWebAPIs();
  const trackers = baseAPIs.trackers;
  if (!trackers) throw new Error('the web APIs serve trackers');
  const reads: TrackerListOptions[] = [];
  const apis: RuntimeAPIs = {
    ...baseAPIs,
    trackers: {
      ...trackers,
      savedFilters,
      list: async (_provider, options) => {
        reads.push(options ?? {});
        return { connected: true, items: [], cursor: null, hasMore: false };
      },
    },
  };

  const Harness: React.FC = () => {
    const referenceBrowser = useReferenceBrowser({ source: `tracker:${PROVIDER}`, directory: null, isMobile: false });
    renders.push(referenceBrowser);
    return <ReferenceBrowserSearch browser={referenceBrowser} onKeyDown={() => undefined} />;
  };

  renders.length = 0;
  await act(async () => {
    root.render(
      <I18nProvider>
        <RuntimeAPIContext.Provider value={apis}><Harness /></RuntimeAPIContext.Provider>
      </I18nProvider>,
    );
  });
  await flush();
  return reads;
};

describe('tracker saved filters', () => {
  test('offers the filters the provider lists and sends the chosen one, remembering it for the account', async () => {
    const reads = await show(undefined, readySavedFilters, 'remember-1');
    expect(current()?.savedFilters).toEqual(SAVED);
    expect(current()?.trackerFilter.saved).toBe('');
    expect(reads.at(-1)?.savedFilter).toBeUndefined();

    await act(async () => { current()?.selectTrackerFilter({ saved: 'f-1' }); });
    await flush();
    expect(current()?.trackerFilter.saved).toBe('f-1');
    expect(reads.at(-1)?.savedFilter).toBe('f-1');
    expect(document.body.textContent).toContain('My queue');

    await act(async () => root.unmount());
    root = createRoot(host);
    await show(undefined, readySavedFilters, 'remember-1');
    expect(current()?.trackerFilter.saved).toBe('f-1');
  });

  test('a tracker without the capability neither reads nor keeps a saved filter', async () => {
    const reads = await show({ saved: false, people: true, priority: true });
    expect(current()?.savedFilters).toEqual([]);
    expect(current()?.trackerFilter.saved).toBe('');
    expect(reads.every((options) => options.savedFilter === undefined)).toBe(true);
  });

  test('never sends one account\'s saved filter on another account\'s first request', async () => {
    await show(undefined, readySavedFilters, 'owner-a');
    await act(async () => { current()?.selectTrackerFilter({ saved: 'f-1' }); });
    await flush();

    await act(async () => root.unmount());
    root = createRoot(host);
    let answer: (value: { connected: boolean; filters: { id: string; name: string }[] }) => void = () => undefined;
    const pending = new Promise<{ connected: boolean; filters: { id: string; name: string }[] }>((resolve) => { answer = resolve; });
    const reads = await show(undefined, () => pending, 'owner-b');

    expect(current()?.trackerFilter.saved).toBe('');
    expect(reads.every((options) => options.savedFilter === undefined)).toBe(true);
    await act(async () => { answer({ connected: true, filters: SAVED }); });
    await flush();
    expect(current()?.trackerFilter.saved).toBe('');

    // Both accounts may pick the same opaque id; each keeps its own.
    await act(async () => { current()?.selectTrackerFilter({ saved: 'f-1' }); });
    await flush();
    expect(reads.at(-1)?.savedFilter).toBe('f-1');

    await act(async () => root.unmount());
    root = createRoot(host);
    await show(undefined, readySavedFilters, 'owner-a');
    expect(current()?.trackerFilter.saved).toBe('f-1');
  });

  test('a switch during an in-flight saved-filter read keeps each answer on its own account', async () => {
    const calls: (string | null | undefined)[] = [];
    const settle = new Map<string, (value: { connected: boolean; filters: { id: string; name: string }[] }) => void>();
    const savedFilters: SavedFilterFetch = (_provider, account) => {
      calls.push(account);
      return new Promise((resolve) => { settle.set(String(account), resolve); });
    };
    await show(undefined, savedFilters, 'switch-a');
    expect(calls).toEqual(['switch-a']);

    await setAccount('switch-b');
    expect(calls).toContain('switch-b');

    await act(async () => { settle.get('switch-a')?.({ connected: true, filters: [{ id: 'a-only', name: 'A only' }] }); });
    await flush();
    expect(current()?.savedFilters).toEqual([]);

    await act(async () => { settle.get('switch-b')?.({ connected: true, filters: SAVED }); });
    await flush();
    expect(current()?.savedFilters).toEqual(SAVED);
  });

  const seed = async (account: string, saved: string) => {
    const { rememberSavedFilter, trackerFilterAccountKey } = await import('./trackerFilterMemory');
    const { getRuntimeKey } = await import('@/lib/runtime-switch');
    const key = trackerFilterAccountKey(getRuntimeKey(), PROVIDER, account);
    rememberSavedFilter(key, saved);
    return key;
  };

  test('keeps the account\'s remembered scope while its list is pending or failed', async () => {
    await seed('scope-1', 'f-1');
    let answer: (value: { connected: boolean; filters: { id: string; name: string }[] }) => void = () => undefined;
    const pending = new Promise<{ connected: boolean; filters: { id: string; name: string }[] }>((resolve) => { answer = resolve; });
    const reads = await show(undefined, () => pending, 'scope-1');
    expect(current()?.trackerFilter.saved).toBe('f-1');
    expect(reads.at(-1)?.savedFilter).toBe('f-1');
    await act(async () => { answer({ connected: true, filters: SAVED }); });
    await flush();
    expect(current()?.trackerFilter.saved).toBe('f-1');
    expect(current()?.savedFilters).toEqual(SAVED);

    await act(async () => root.unmount());
    root = createRoot(host);
    await seed('scope-2', 'f-1');
    const failed = await show(undefined, async () => { throw new Error('filters are down'); }, 'scope-2');
    expect(current()?.trackerFilter.saved).toBe('f-1');
    expect(failed.every((options) => options.savedFilter === 'f-1')).toBe(true);
  });

  test('keeps the scope while the account is disconnected', async () => {
    await seed('offline-1', 'f-1');
    const reads = await show(undefined, async () => ({ connected: false, filters: [] }), 'offline-1');
    expect(current()?.savedFiltersConnected).toBe(false);
    expect(current()?.trackerFilter.saved).toBe('f-1');
    expect(document.body.textContent).toContain('Saved filters');
    expect(reads.every((options) => options.savedFilter === 'f-1')).toBe(true);
  });

  test('clears a remembered saved filter that the settled list no longer offers', async () => {
    const key = await seed('removed-1', 'f-9');
    const reads = await show(undefined, readySavedFilters, 'removed-1');
    expect(current()?.trackerFilter.saved).toBe('');
    expect(reads.at(-1)?.savedFilter).toBeUndefined();
    const { rememberedSavedFilter } = await import('./trackerFilterMemory');
    expect(rememberedSavedFilter(key)).toBe('');
  });

  test('a refresh that removes the chosen filter clears it once, and a later refresh keeps it cleared', async () => {
    let listed = SAVED;
    await show(undefined, async () => ({ connected: true, filters: listed }), 'refresh-1');
    await act(async () => { current()?.selectTrackerFilter({ saved: 'f-1' }); });
    await flush();
    expect(current()?.trackerFilter.saved).toBe('f-1');

    const { refreshTrackerSavedFilters } = await import('./referenceSources');
    listed = [SAVED[1]];
    await act(async () => { refreshTrackerSavedFilters(); });
    await flush();
    expect(current()?.trackerFilter.saved).toBe('');

    listed = SAVED;
    await act(async () => { refreshTrackerSavedFilters(); });
    await flush();
    expect(current()?.trackerFilter.saved).toBe('');
  });

  test('a read from before a refresh never answers for it, so it cannot clear the chosen filter', async () => {
    const answers: ((value: { connected: boolean; filters: { id: string; name: string }[] }) => void)[] = [];
    const savedFilters: SavedFilterFetch = () => new Promise((resolve) => { answers.push(resolve); });
    await seed('stale-1', 'f-1');
    const reads = await show(undefined, savedFilters, 'stale-1');
    expect(answers).toHaveLength(1);

    const { refreshTrackerSavedFilters } = await import('./referenceSources');
    await act(async () => { refreshTrackerSavedFilters(); });
    await flush();
    expect(answers).toHaveLength(2);

    await act(async () => { answers[1]({ connected: true, filters: SAVED }); });
    await flush();
    expect(current()?.savedFilters).toEqual(SAVED);

    await act(async () => { answers[0]({ connected: true, filters: [] }); });
    await flush();
    expect(current()?.savedFilters).toEqual(SAVED);
    expect(current()?.trackerFilter.saved).toBe('f-1');
    expect(reads.at(-1)?.savedFilter).toBe('f-1');
  });

  test('keeps Status, People and Priority across accounts; only the saved filter follows the account', async () => {
    await show(undefined, readySavedFilters, 'scope-acct-a');
    await act(async () => { current()?.selectTrackerFilter({ state: 'all', people: 'me', priority: 'high', saved: 'f-1' }); });
    await flush();

    await act(async () => root.unmount());
    root = createRoot(host);
    await show(undefined, readySavedFilters, 'scope-acct-b');
    expect(current()?.trackerFilter).toEqual({ state: 'all', people: 'me', priority: 'high', saved: '' });
  });

  test('keeps Status, People and Priority across a runtime switch; the saved filter stays with its runtime', async () => {
    const [{ useTrackerReferenceFilter }, { linearLikeTrackerDescriptor }] = await Promise.all([
      import('@/hooks/useTrackerReferenceFilter'),
      import('@/lib/trackers/descriptor.fixture'),
    ]);
    const base = linearLikeTrackerDescriptor();
    const descriptors = {
      'ext-jira': { ...base, id: 'ext-jira', stateFilters: ['open', 'all', 'done'], capabilities: { ...base.capabilities, filters: { saved: true, people: true, priority: true } } },
      linear: { ...base, id: 'linear', stateFilters: ['open', 'all', 'done'], capabilities: { ...base.capabilities, filters: { saved: false, people: true, priority: true } } },
    };
    const seen: { filter: TrackerReferenceFilter; select: (patch: Partial<TrackerReferenceFilter>) => void }[] = [];
    const Probe: React.FC<{ runtimeKey: string; provider: 'ext-jira' | 'linear' }> = ({ runtimeKey, provider }) => {
      seen.push(useTrackerReferenceFilter({
        runtimeKey, provider, account: 'runtime-acct', descriptor: descriptors[provider],
        savedFilters: SAVED, savedFiltersSettled: true, savedFiltersConnected: true,
      }));
      return null;
    };
    for (const provider of ['ext-jira', 'linear'] as const) {
      await act(async () => { root.render(<Probe runtimeKey="url:a" provider={provider} />); });
      const scope: Partial<TrackerReferenceFilter> = { state: 'done', people: 'created', priority: 'low' };
      const patch = provider === 'linear' ? scope : { ...scope, saved: 'f-1' };
      await act(async () => { seen.at(-1)?.select(patch); });
      await act(async () => { root.render(<Probe runtimeKey="url:b" provider={provider} />); });
      expect(seen.at(-1)?.filter).toEqual({ state: 'done', people: 'created', priority: 'low', saved: '' });
      await act(async () => { root.render(<Probe runtimeKey="url:a" provider={provider} />); });
      expect(seen.at(-1)?.filter.saved).toBe(provider === 'linear' ? '' : 'f-1');
    }
  });

  test('keeps the remembered scope on a tracker without saved filters, Linear included', async () => {
    await show({ saved: false, people: true, priority: true }, readySavedFilters, 'plain-acct-a');
    await act(async () => { current()?.selectTrackerFilter({ state: 'done', people: 'created', priority: 'low' }); });
    await flush();

    await act(async () => root.unmount());
    root = createRoot(host);
    const reads = await show({ saved: false, people: true, priority: true }, readySavedFilters, 'plain-acct-b');
    expect(current()?.trackerFilter).toEqual({ state: 'done', people: 'created', priority: 'low', saved: '' });
    expect(reads.every((options) => options.savedFilter === undefined)).toBe(true);
  });
});
