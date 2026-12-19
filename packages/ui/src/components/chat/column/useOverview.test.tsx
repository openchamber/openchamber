import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { SyncRuntimeContext, type SyncRuntime } from '@/sync/sync-runtime-context';
import { useI18nStore } from '@/lib/i18n';
import { useOverview } from './useOverview';

const DIRECTORY = '/repo';
const SESSION = 'ses_lead';

const controlCallSchema = z.object({
  action: z.string(),
  input: z.object({
    sessionId: z.string(),
    locale: z.string().optional(),
  }),
});

type ControlCall = z.infer<typeof controlCallSchema>;

describe('useOverview locale forwarding', () => {
  let globals: Map<string, PropertyDescriptor | undefined>;
  let root: Root;
  let runtime: SyncRuntime;
  let calls: ControlCall[];
  const previousLocale = useI18nStore.getState().locale;

  beforeEach(() => {
    jest.useFakeTimers();
    calls = [];
    const summaryByLocale = new Map<string, string>();
    const dom = new Window({ url: 'https://local.test/' });
    Object.defineProperty(dom.document, 'hidden', { configurable: true, value: false });

    const fetchStub = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const text = z.string().catch('{}').parse(init?.body);
      const call = controlCallSchema.parse(JSON.parse(text));
      calls.push(call);
      const locale = call.input.locale ?? '';
      if (call.action === 'lead.refreshOverview' && locale) {
        summaryByLocale.clear();
        summaryByLocale.set(locale, locale === 'zh-CN' ? '已完成中文总结' : 'German summary');
      }
      const hasCurrent = Boolean(locale && summaryByLocale.has(locale));
      const latestSummary = [...summaryByLocale.values()][0] ?? '';
      return Response.json({
        sessionId: SESSION,
        stale: false,
        summary: latestSummary,
        summaryAt: summaryByLocale.size > 0 ? 1000 : null,
        summaryOutdated: summaryByLocale.size > 0 && !hasCurrent,
        pools: [],
        evidence: [],
        decisions: [],
        nextBefore: null,
        refresh: { running: false, needed: !hasCurrent, nextAllowedAt: null, error: null },
        strategy: { enabled: false, running: false, error: null, lastReviewAt: null },
      });
    };

    globals = new Map();
    for (const [name, value] of Object.entries({
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      fetch: fetchStub,
      IS_REACT_ACT_ENVIRONMENT: true,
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
    useI18nStore.setState({ locale: previousLocale });
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    jest.useRealTimers();
  });

  const settle = async () => {
    await act(async () => {
      jest.advanceTimersByTime(250);
      for (let index = 0; index < 20; index += 1) {
        await Promise.resolve();
      }
    });
  };

  test('forwards the active UI locale on overview and refresh reads and reloads when locale changes', async () => {
    useI18nStore.setState({ locale: 'zh-CN' });
    const Probe = () => {
      useOverview({ sessionId: SESSION, directory: DIRECTORY, sent: 0, agents: false });
      return null;
    };

    await act(async () => {
      root.render(React.createElement(SyncRuntimeContext.Provider, { value: runtime }, React.createElement(Probe)));
    });
    await settle();

    expect(calls.map((call) => [call.action, call.input.locale])).toEqual([
      ['lead.overview', 'zh-CN'],
      ['lead.refreshOverview', 'zh-CN'],
    ]);

    calls = [];
    await act(async () => {
      useI18nStore.setState({ locale: 'de' });
    });
    await settle();

    expect(calls.map((call) => [call.action, call.input.locale])).toEqual([
      ['lead.overview', 'de'],
      ['lead.refreshOverview', 'de'],
    ]);
  });
});
