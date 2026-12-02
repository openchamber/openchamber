import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { RuntimeAPIs, TrackerListOptions } from '@/lib/api/types';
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

type SavedFilterFetch = () => Promise<{ connected: boolean; filters: { id: string; name: string }[] }>;
const readySavedFilters: SavedFilterFetch = async () => ({ connected: true, filters: SAVED });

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
    import('../../../../web/src/api/index'),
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

  const seed = async (account: string, saved: string) => {
    const { rememberTrackerFilter, trackerFilterOwnerKey } = await import('./trackerFilterMemory');
    const { getRuntimeKey } = await import('@/lib/runtime-switch');
    const { DEFAULT_TRACKER_FILTER } = await import('./referencePickerItems');
    const key = trackerFilterOwnerKey(getRuntimeKey(), PROVIDER, account);
    rememberTrackerFilter(key, { ...DEFAULT_TRACKER_FILTER, saved });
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
    const { rememberedTrackerFilter } = await import('./trackerFilterMemory');
    expect(rememberedTrackerFilter(key)?.saved).toBe('');
  });
});
