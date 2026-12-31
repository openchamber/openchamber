import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { z } from 'zod';
import { I18nContext, type I18nContextValue } from '@/lib/i18n/react-context';
import { LOCALES, type Locale } from '@/lib/i18n/runtime';
import { dispatchToolViewEvent } from '@/lib/openchamberEvents';
import { notifySettingsSynced } from '@/lib/settingsSynced';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { SyncRuntimeContext, type SyncRuntime } from '@/sync/sync-runtime-context';
import { useOverview, type OverviewState } from './useOverview';
import { WorkStatusRecapSection } from '../work-status/WorkStatusRecapSection';
import { useUIStore } from '@/stores/useUIStore';
import { PauseClock } from '@/components/ui/pause-clock';

const DIRECTORY = '/repo';
const SESSION = 'ses_lead';
const controlRequestSchema = z.object({
  action: z.string(),
  input: z.object({ sessionId: z.string(), compact: z.boolean(), locale: z.string().optional(), enabled: z.boolean().optional() }),
});

const i18nValue = (locale: Locale): I18nContextValue => ({
  locale,
  direction: 'ltr',
  locales: LOCALES,
  setLocale: () => undefined,
  label: () => locale,
  t: (key) => key,
});

let globals: Map<string, PropertyDescriptor | undefined>;
let root: Root;
let runtime: SyncRuntime;
let requests: z.infer<typeof controlRequestSchema>[];
let state: OverviewState | undefined;
let refresh: NonNullable<OverviewState['data']>['refresh'];
let summary = '';

const Probe = ({ showSummary = true }: { showSummary?: boolean }) => {
  const overview = useOverview({ sessionId: SESSION, directory: DIRECTORY, sent: 0 });
  React.useEffect(() => { state = overview; });
  return <div ref={showSummary ? overview.summaryRef : undefined} />;
};

const settle = async () => {
  await act(async () => {
    jest.advanceTimersByTime(250);
    for (let step = 0; step < 20; step += 1) await Promise.resolve();
  });
};

const render = async (locale: Locale, showSummary = true) => {
  await act(async () => root.render(
    <SyncRuntimeContext.Provider value={runtime}>
      <I18nContext.Provider value={i18nValue(locale)}><Probe showSummary={showSummary} /></I18nContext.Provider>
    </SyncRuntimeContext.Provider>,
  ));
  await settle();
};

beforeEach(() => {
  jest.useFakeTimers();
  requests = [];
  summary = '';
  state = undefined;
  refresh = { running: false, needed: true, nextAllowedAt: null, error: null };
  const dom = new Window({ url: 'https://local.test/' });
  Object.defineProperty(dom.document, 'hidden', { configurable: true, value: false });
  const fetchStub = async (_input: RequestInfo | URL, init?: RequestInit) => {
    const request = controlRequestSchema.parse(JSON.parse(z.string().parse(init?.body)));
    requests.push(request);
    return Response.json({
      sessionId: request.input.sessionId, stale: false, summary, summaryAt: summary ? 1700000000000 : null, summaryOutdated: refresh.needed,
      pools: [{ poolId: 'pool', revision: 2, goal: 'Release', state: 'done', total: 1, done: 1, running: 0, blocked: 0, closedAt: 123456 }],
      evidence: [], decisions: [], nextBefore: null,
      refresh,
      strategy: { enabled: false, running: false, error: null, lastReviewAt: null },
    });
  };
  globals = new Map();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, CustomEvent: dom.CustomEvent, fetch: fetchStub, IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  })) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const childStores = new ChildStoreManager();
  childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ status: 'complete', session_status: {}, message: {} });
  const runtimeKey = 'overview-locale-test';
  runtime = {
    childStores,
    runtimeKey,
    sdk: OpenCode.make({ baseUrl: 'https://local.test', fetch: async () => { throw new Error('not used'); } }),
    messageLoader: new SessionMessageLoader(childStores, {
      sdk: { getSessionMessages: async () => { throw new Error('not used'); } },
      runtimeKey,
    }),
    currentDirectory: { get: () => DIRECTORY, subscribe: () => () => undefined },
  };
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  runtime.messageLoader.dispose();
  runtime.childStores.disposeAll();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  jest.useRealTimers();
});

const expectNoOverview = async (sessionId: string | null, directory: string | null) => {
  runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session: [{
    id: 'ses_ordinary', projectID: 'project', directory: DIRECTORY, title: 'Chat', cost: 0, time: { created: 1, updated: 2, idle: 3 },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    metadata: { openchamber: { assist: { recap: 'Ready recap', forMessageID: 'msg_1', generatedAt: 3 } } },
  }] });
  const subscribe = spyOn(runtime.currentDirectory, 'subscribe');
  await act(async () => root.render(
    <SyncRuntimeContext.Provider value={runtime}><I18nContext.Provider value={i18nValue('en')}>
      <WorkStatusRecapSection sessionId={sessionId} directory={directory} />
    </I18nContext.Provider></SyncRuntimeContext.Provider>,
  ));
  dispatchToolViewEvent({ type: 'openchamber:lead-overview-changed', properties: { sessionId: sessionId ?? SESSION } });
  await settle();
  expect(subscribe).not.toHaveBeenCalled();
  expect(requests).toEqual([]);
  expect(document.querySelector('p')?.textContent).toBe(directory ? 'Ready recap' : undefined);
};

test('draft Recap needs no directory', () => expectNoOverview(null, null));
test('opening Recap before the session arrives needs no directory', () => expectNoOverview('ses_loading', null));
test('ordinary Recap never subscribes to Overview or reads its history', () => expectNoOverview('ses_ordinary', DIRECTORY));

const leadRecap = async (at?: number) => {
  const session = {
    id: SESSION, projectID: 'project', directory: DIRECTORY, title: 'Lead', cost: 0, time: { created: 1, updated: 2, idle: 3 },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    metadata: { openchamber: { lead: at ? { at } : null } },
  };
  await act(async () => {
    runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session: [session] });
    root.render(<SyncRuntimeContext.Provider value={runtime}><I18nContext.Provider value={i18nValue('en')}>
      <WorkStatusRecapSection sessionId={SESSION} directory={DIRECTORY} />
    </I18nContext.Provider></SyncRuntimeContext.Provider>);
  });
};

test('Recap wraps the entire lead summary including the last blocker', async () => {
  summary = `${'Stable/Canary works. '.repeat(30)}Signing is blocked.`;
  refresh.needed = false;
  await leadRecap(1);
  await settle();
  const paragraph = document.querySelector('p');
  expect(paragraph?.textContent).toBe(summary);
  expect(paragraph?.className).toContain('[overflow-wrap:anywhere]');
});

test('turning lead mode back on rejects the previous summary even if the server returns it again', async () => {
  summary = 'Former team';
  refresh.needed = false;
  await leadRecap(1);
  await settle();
  expect(document.querySelector('p')?.textContent).toBe(summary);
  await leadRecap();
  expect(document.querySelector('p')).toBeNull();
  const inserted: string[] = [];
  const changes = new window.MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) inserted.push(node.textContent ?? '');
  });
  changes.observe(document.body, { childList: true, subtree: true });
  await leadRecap(1700000000001);
  expect(document.querySelector('p')).toBeNull();
  await settle();
  changes.disconnect();
  expect(document.querySelector('p')).toBeNull();
  expect(inserted.join('')).not.toContain(summary);
});

test('a summary delivered only by HTTP stops reading once scrolled out of view', async () => {
  let intersect: (visible: boolean) => void = () => { throw new Error('Missing observer'); };
  globals.set('IntersectionObserver', Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver'));
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: class {
    constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
      intersect = visible => notify([{ isIntersecting: visible }]);
    }
    observe() {}
    disconnect() {}
  } });
  summary = 'HTTP only';
  refresh.nextAllowedAt = Date.now() + 900_000;
  await leadRecap(1);
  await settle();
  expect(document.querySelector('p')?.textContent).toBe(summary);
  await act(async () => intersect(true));
  await settle();
  await act(async () => intersect(false));
  requests = [];
  dispatchToolViewEvent({ type: 'openchamber:lead-overview-changed', properties: { sessionId: SESSION } });
  await settle();
  await act(async () => { jest.advanceTimersByTime(900_000); });
  await settle();
  expect(requests.map(r => r.action)).toEqual([]);
  await act(async () => intersect(true));
  await settle();
  expect(requests.map(r => r.action)).toEqual(['lead.overview', 'lead.refreshOverview']);
});

test('the same docked Recap paints each session immediately and updates the paragraph and date in place', async () => {
  const { WorkStatusPanel } = await import('../work-status/WorkStatusPanel');
  const { WORK_STATUS_SECTION_IDS } = await import('../work-status/sections');
  const { TooltipProvider } = await import('@/components/ui/tooltip');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../browser/src/api/index');
  const apis = createWebAPIs();
  const { workStatusHiddenSections } = useUIStore.getState();
  useUIStore.setState({ workStatusHiddenSections: WORK_STATUS_SECTION_IDS.filter(id => id !== 'recap') });
  const base = {
    projectID: 'project', directory: DIRECTORY, title: 'Session', cost: 0, time: { created: 1, updated: 2, idle: 3 },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  };
  runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session: [
    { ...base, id: 'ses_a', metadata: { openchamber: { assist: { recap: 'Ready recap', forMessageID: 'msg_1', generatedAt: 3 } } } },
    { ...base, id: 'ses_b', metadata: { openchamber: { lead: { at: 1, summary: { sessionId: 'ses_b', at: 100, text: 'Second **team**' } } } } },
    { ...base, id: SESSION, metadata: { openchamber: { lead: { at: 1, summary: { sessionId: SESSION, at: 200, text: 'Saved `summary`' } } } } },
    { ...base, id: 'ses_new', metadata: { openchamber: { lead: { at: 1 } } } },
  ] });
  const show = (sessionId: string) => act(async () => root.render(
    <SyncRuntimeContext.Provider value={runtime}><I18nContext.Provider value={i18nValue('en')}><TooltipProvider>
      <RuntimeAPIContext.Provider value={apis}><WorkStatusPanel visible reserved sessionId={sessionId} directory={DIRECTORY} /></RuntimeAPIContext.Provider>
    </TooltipProvider></I18nContext.Provider></SyncRuntimeContext.Provider>,
  ));
  const width = () => document.querySelector<HTMLElement>('.oc-status-column')?.style.width;
  const original = globalThis.fetch;
  const pending: Array<() => void> = [];
  Object.defineProperty(globalThis, 'fetch', { configurable: true, value: async (url: RequestInfo | URL, init?: RequestInit) => {
    await new Promise<void>(resolve => pending.push(resolve));
    return original(url, init);
  } });
  try {
    await show('ses_a');
    expect(document.body.textContent).toContain('Ready recap');
    const before = width();
    expect(parseFloat(before ?? '')).toBeGreaterThan(0);
    const section = () => document.querySelector('[data-work-status-section=recap]');
    const originalSection = section();
    const paragraph = originalSection?.querySelector('p');
    await show('ses_b');
    expect(section()?.querySelector('p')?.textContent).toBe('Second team');
    expect(section()).toBe(originalSection);
    const date = section()?.querySelector('time');
    expect(date?.dateTime).toBe(new Date(100).toISOString());
    await show(SESSION);
    expect(section()).toBe(originalSection);
    expect(section()?.querySelector('p')).toBe(paragraph);
    expect(paragraph?.textContent).toBe('Saved summary');
    expect(date?.dateTime).toBe(new Date(200).toISOString());
    await settle();
    expect(width()).toBe(before);
    expect(pending).toHaveLength(1);
    pending.shift()?.();
    await settle();
    expect(requests.map(r => r.action)).toEqual(['lead.overview']);
    expect(paragraph?.textContent).toBe('Saved summary');
    expect(width()).toBe(before);
    summary = 'Team summary';
    refresh.needed = false;
    expect(pending).toHaveLength(1);
    pending.shift()?.();
    await settle();
    expect(document.body.textContent).toContain(summary);
    expect(section()?.querySelector('p')).toBe(paragraph);
    expect(section()?.querySelector('time')).toBe(date);
    expect(date?.dateTime).toBe(new Date(1700000000000).toISOString());
    expect(width()).toBe(before);
    await show('ses_a');
    expect(section()?.querySelector('p')).toBe(paragraph);
    expect(paragraph?.textContent).toBe('Ready recap');
    expect(section()?.querySelector('time')).toBeNull();
    await show('ses_new');
    expect(section()).toBeNull();
    expect(width()).toBe('0px');
    await settle();
    expect(section()).toBeNull();
    expect(pending).toHaveLength(1);
    summary = '';
    refresh.needed = true;
    pending.shift()?.();
    await settle();
    expect(section()).toBeNull();
    expect(width()).toBe('0px');
    expect(pending).toHaveLength(1);
    summary = 'First summary';
    refresh.needed = false;
    pending.shift()?.();
    await settle();
    expect(section()?.querySelector('p')?.textContent).toBe(summary);
    expect(width()).toBe(before);
  } finally {
    await act(async () => root.render(null));
    useUIStore.setState({ workStatusHiddenSections });
  }
});

test('a lead recap follows Overview and its cooldown, except in VS Code', async () => {
  const session = {
    id: SESSION, projectID: 'project', directory: DIRECTORY, title: 'Lead', cost: 0, time: { created: 1, updated: 2, idle: 3 },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    metadata: { openchamber: { lead: { at: 1 }, assist: { recap: 'Old turn', forMessageID: 'msg_1', generatedAt: 3 } } },
  };
  runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session: [session] });
  const show = async (visible = true, paused = false) => {
    await act(async () => root.render(
      <SyncRuntimeContext.Provider value={runtime}>
        <I18nContext.Provider value={i18nValue('en')}><PauseClock paused={paused}>
          <WorkStatusRecapSection directory={DIRECTORY} sessionId={SESSION} visible={visible} />
        </PauseClock></I18nContext.Provider>
      </SyncRuntimeContext.Provider>,
    ));
    await settle();
  };
  await show(false);
  await show(true, true);
  await act(async () => { jest.advanceTimersByTime(24 * 60 * 60 * 1000); });
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  await show();
  await act(async () => { useUIStore.getState().setWorkStatusSectionExpanded('recap', false); });
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  await act(async () => { document.dispatchEvent(new window.Event('visibilitychange')); });
  await settle();
  expect(requests).toEqual([]);
  expect(document.querySelector('button')).toBeNull();
  refresh = { running: false, needed: true, nextAllowedAt: Date.now() + 900_000, error: 'unavailable' };
  await act(async () => { useUIStore.getState().setWorkStatusSectionExpanded('recap', true); });
  await show();
  expect(document.body.textContent).toBe('');
  summary = 'Two checks remain.';
  refresh.error = null;
  requests = [];
  dispatchToolViewEvent({ type: 'openchamber:lead-overview-changed', properties: { sessionId: SESSION } });
  await settle();
  expect(requests.map(r => r.action)).toEqual(['lead.overview']);
  expect(document.body.textContent).toContain(summary);
  expect(document.body.textContent).not.toContain('walkthrough.stop.staleShort');
  expect(document.querySelector('time')?.dateTime).toBe(new Date(1700000000000).toISOString());
  await act(async () => { jest.advanceTimersByTime(900_000); });
  await settle();
  expect(requests.map(r => r.action)).toEqual(['lead.overview', 'lead.overview', 'lead.refreshOverview']);
  await act(async () => { document.querySelector('button')?.click(); });
  requests = [];
  dispatchToolViewEvent({ type: 'openchamber:lead-overview-changed', properties: { sessionId: SESSION } });
  await settle();
  expect(requests).toEqual([]);
  await act(async () => { useUIStore.getState().setWorkStatusSectionExpanded('recap', true); });
  await act(async () => { useUIStore.setState({ sessionRecapEnabled: false }); });
  expect(document.body.textContent).toBe('');
  Object.assign(window, { __VSCODE_CONFIG__: {} });
  requests = [];
  await act(async () => { useUIStore.setState({ sessionRecapEnabled: true }); });
  await show();
  expect(document.body.textContent).toContain('Old turn');
  expect(requests).toEqual([]);
});

test('hiding the summary leaves the reader idle and returning checks the deadline against the saved summary', async () => {
  summary = 'Last team update';
  refresh.nextAllowedAt = Date.now() + 900_000;
  await render('en');
  expect(requests.map(r => r.action)).toEqual(['lead.overview']);
  requests = [];
  await render('en', false);
  await act(async () => { jest.advanceTimersByTime(900_000); });
  await settle();
  expect(requests).toEqual([]);
  expect(state?.data?.summary).toBe(summary);
  await render('en');
  expect(requests.map(r => r.action)).toEqual(['lead.overview', 'lead.refreshOverview']);
});

test('a settings save rechecks the model after failure even within the cooldown', async () => {
  refresh = { running: false, needed: true, nextAllowedAt: Date.now() + 900_000, error: 'unavailable', reason: 'no-response' };
  await render('en');
  expect(state?.data?.refresh.reason).toBe('no-response');
  expect(requests.map(request => request.action)).toEqual(['lead.overview', 'lead.refreshOverview']);
  requests = [];
  dispatchToolViewEvent({ type: 'openchamber:lead-overview-changed', properties: { sessionId: SESSION } });
  await settle();
  expect(requests.map(request => request.action)).toEqual(['lead.overview']);
  notifySettingsSynced();
  await settle();
  expect(requests.map(request => request.action)).toEqual(['lead.overview', 'lead.overview', 'lead.refreshOverview']);
});

test('preserves permanent closure separately from a completed queue', async () => {
  await render('en');
  expect(state?.data?.pools[0]).toMatchObject({ state: 'done', closedAt: 123456 });
});

test('only the visible lead reads a burst of changes and catches up once after restoring the window', async () => {
  const changed = (sessionId: string) => dispatchToolViewEvent({ type: 'openchamber:lead-overview-changed', properties: { sessionId } });
  const show = (detail: boolean) => act(async () => {
    window.dispatchEvent(new CustomEvent('openchamber:window-visibility', { detail }));
  });
  await render('en');
  requests = [];
  changed('another');
  await settle();
  expect(requests).toHaveLength(0);
  for (let index = 0; index < 20; index++) changed(SESSION);
  await settle();
  expect(requests.map(request => request.action)).toEqual(['lead.overview', 'lead.refreshOverview']);
  requests = [];
  changed(SESSION);
  await show(false);
  changed(SESSION);
  await settle();
  expect(requests).toHaveLength(0);
  await show(true);
  await settle();
  expect(requests.map(request => request.action)).toEqual(['lead.overview', 'lead.refreshOverview']);
});

test('useOverview sends the active locale on reads, refreshes and strategy updates and re-reads after a locale change', async () => {
  const input = { sessionId: SESSION, compact: true };
  await render('zh-CN');
  expect(requests).toEqual([
    { action: 'lead.overview', input: { ...input, locale: 'zh-CN' } },
    { action: 'lead.refreshOverview', input: { ...input, locale: 'zh-CN' } },
  ]);

  requests = [];
  await render('uk');
  expect(requests).toEqual([
    { action: 'lead.overview', input: { ...input, locale: 'uk' } },
    { action: 'lead.refreshOverview', input: { ...input, locale: 'uk' } },
  ]);

  requests = [];
  await act(async () => { await state?.run({ enabled: true }); });
  await settle();
  expect(requests[0]).toEqual({ action: 'lead.strategy', input: { ...input, locale: 'uk', enabled: true } });
});
