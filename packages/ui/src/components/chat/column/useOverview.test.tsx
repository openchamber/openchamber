import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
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

const Probe = () => {
  const overview = useOverview({ sessionId: SESSION, directory: DIRECTORY, sent: 0, agents: false });
  React.useEffect(() => { state = overview; });
  return null;
};

const settle = async () => {
  await act(async () => {
    jest.advanceTimersByTime(250);
    for (let step = 0; step < 20; step += 1) await Promise.resolve();
  });
};

const render = async (locale: Locale) => {
  await act(async () => root.render(
    <SyncRuntimeContext.Provider value={runtime}>
      <I18nContext.Provider value={i18nValue(locale)}><Probe /></I18nContext.Provider>
    </SyncRuntimeContext.Provider>,
  ));
  await settle();
};

beforeEach(() => {
  jest.useFakeTimers();
  requests = [];
  state = undefined;
  refresh = { running: false, needed: true, nextAllowedAt: null, error: null };
  const dom = new Window({ url: 'https://local.test/' });
  Object.defineProperty(dom.document, 'hidden', { configurable: true, value: false });
  const fetchStub = async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(controlRequestSchema.parse(JSON.parse(z.string().parse(init?.body))));
    return Response.json({
      sessionId: SESSION, stale: false, summary: '', summaryAt: null,
      pools: [{ poolId: 'pool', revision: 2, goal: 'Release', state: 'done', total: 1, done: 1, running: 0, blocked: 0, closedAt: 123456 }],
      evidence: [], decisions: [], nextBefore: null,
      refresh,
      strategy: { enabled: false, running: false, error: null, lastReviewAt: null },
    });
  };
  globals = new Map();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, CustomEvent: dom.CustomEvent, fetch: fetchStub, IS_REACT_ACT_ENVIRONMENT: true,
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
