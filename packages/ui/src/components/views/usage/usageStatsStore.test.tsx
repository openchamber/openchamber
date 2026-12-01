import { describe, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import type { UsageStats, UsageTools } from '@/lib/opencode/session-stats';

import { createUsageStatsStore, usageStatsKey, useTodayRollover, type UsageStatsQuery, type UsageStatsRequest } from './usageStatsStore';

const toolCalls = (calls: number): UsageTools => ({ mode: 'detail', totals: { calls, succeeded: calls, failed: 0, unfinished: 0 }, usage: [] });

const report = (prompts: number): UsageStats => ({
  range: { from: 0, to: 1 },
  sessions: 1,
  subagents: 0,
  prompts,
  steps: prompts,
  tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  cost: 0,
  tools: { mode: 'none' },
  activeDays: 1,
  streak: 1,
  activity: [],
  models: [],
});

type Pending = { request: UsageStatsRequest; query: UsageStatsQuery; resolve: (stats: UsageStats) => void; reject: (error: Error) => void };

type PendingTools = {
  request: UsageStatsRequest;
  window: UsageStats['range'];
  timeZone: string;
  resolve: (tools: UsageTools) => void;
  reject: (error: Error) => void;
};

function setup(initialNow = 1000) {
  let clock = initialNow;
  const pending: Pending[] = [];
  const pendingTools: PendingTools[] = [];
  let runtime = 'runtime-a';
  let zone = 'UTC';
  const store = createUsageStatsStore(
    (request, query) => new Promise<UsageStats>((resolve, reject) => pending.push({ request, query, resolve, reject })),
    () => runtime,
    () => clock,
    (request, window, timeZone) =>
      new Promise<UsageTools>((resolve, reject) => pendingTools.push({ request, window, timeZone, resolve, reject })),
    () => zone,
  );
  return {
    store,
    pending,
    pendingTools,
    setRuntime: (next: string) => { runtime = next; },
    setZone: (next: string) => { zone = next; },
    setNow: (next: number) => { clock = next; },
  };
}

const A: UsageStatsRequest = { range: '7d', projectDirectory: null };
const B: UsageStatsRequest = { range: '30d', projectDirectory: '/code/app' };
const entry = (ctx: ReturnType<typeof setup>, request: UsageStatsRequest, runtime = 'runtime-a', zone = 'UTC') =>
  ctx.store.getState().entries[usageStatsKey(runtime, request, zone)];

describe('usage stats cache', () => {
  test('keys by runtime, range and project', () => {
    expect(usageStatsKey('r', A)).not.toBe(usageStatsKey('r', { ...A, range: '30d' }));
    expect(usageStatsKey('r', A)).not.toBe(usageStatsKey('r', { ...A, projectDirectory: '/x' }));
    expect(usageStatsKey('r', A)).not.toBe(usageStatsKey('s', A));
    expect(usageStatsKey('r', A, 'Asia/Tokyo')).not.toBe(usageStatsKey('r', A, 'America/Los_Angeles'));
  });

  test('keeps two custom windows and a preset apart', () => {
    const march = usageStatsKey('r', { ...A, range: { start: '2026-03-01', end: '2026-03-31' } });
    const april = usageStatsKey('r', { ...A, range: { start: '2026-04-01', end: '2026-04-30' } });
    expect(march).not.toBe(april);
    expect(march).not.toBe(usageStatsKey('r', A));
    expect(march).toBe(usageStatsKey('r', { ...A, range: { start: '2026-03-01', end: '2026-03-31' } }));
  });

  test('fetches a key once and serves it from cache until forced', async () => {
    const ctx = setup();
    const first = ctx.store.getState().load(A);
    ctx.pending[0].resolve(report(3));
    await first;
    expect(entry(ctx, A)).toEqual({ stats: report(3), fetchedAt: 1000, loading: false, error: null });

    await ctx.store.getState().load(A);
    expect(ctx.pending).toHaveLength(1);

    void ctx.store.getState().load(A, { force: true });
    expect(ctx.pending).toHaveLength(2);
    expect(entry(ctx, A)?.stats).toEqual(report(3));
    expect(entry(ctx, A)?.loading).toBe(true);
  });

  test('a failed refresh keeps the cached report', async () => {
    const ctx = setup();
    const first = ctx.store.getState().load(A);
    ctx.pending[0].resolve(report(3));
    await first;
    const refresh = ctx.store.getState().load(A, { force: true });
    ctx.pending[1].reject(new Error('offline'));
    await refresh;
    expect(entry(ctx, A)).toEqual({ stats: report(3), fetchedAt: 1000, loading: false, error: 'offline' });
  });

  test('a read that finishes after switching filters lands on its own key only', async () => {
    const ctx = setup();
    const a = ctx.store.getState().load(A);
    const b = ctx.store.getState().load(B);
    ctx.pending[1].resolve(report(2));
    await b;
    ctx.pending[0].resolve(report(9));
    await a;
    expect(entry(ctx, A)?.stats).toEqual(report(9));
    expect(entry(ctx, B)?.stats).toEqual(report(2));
  });

  test('a zone change during the project lookup keeps each zone\'s read on its own report', async () => {
    const previousZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const ctx = setup();
    const moveTo = (zone: string) => {
      process.env.TZ = zone;
      ctx.setZone(zone);
    };
    try {
      const custom: UsageStatsRequest = { range: { start: '2026-03-01', end: '2026-03-31' }, projectDirectory: '/code/app' };
      const tools = (zone: string) => ctx.store.getState().toolEntries[usageStatsKey('runtime-a', custom, zone)];
      const first = ctx.store.getState().load(A);
      ctx.pending[0].resolve(report(5));
      await first;
      void ctx.store.getState().loadTools(A);
      ctx.pending.length = 0;
      ctx.pendingTools.length = 0;

      moveTo('Asia/Tokyo');
      const tokyo = ctx.store.getState().load(custom);
      moveTo('America/Los_Angeles');
      const losAngeles = ctx.store.getState().load(custom);

      const tokyoWindow = { from: Date.UTC(2026, 1, 28, 15), to: Date.UTC(2026, 2, 31, 15) };
      const losAngelesWindow = { from: Date.UTC(2026, 2, 1, 8), to: Date.UTC(2026, 3, 1, 7) };
      expect(ctx.pending.map((read) => read.query)).toEqual([
        { ...tokyoWindow, timeZone: 'Asia/Tokyo' },
        { ...losAngelesWindow, timeZone: 'America/Los_Angeles' },
      ]);
      ctx.pending[1].resolve({ ...report(2), range: losAngelesWindow });
      await losAngeles;
      ctx.pending[0].resolve({ ...report(1), range: tokyoWindow });
      await tokyo;
      expect(entry(ctx, custom, 'runtime-a', 'Asia/Tokyo')?.stats?.prompts).toBe(1);
      expect(entry(ctx, custom, 'runtime-a', 'America/Los_Angeles')?.stats?.prompts).toBe(2);

      const reads = ctx.pendingTools.map(({ window, timeZone }) => ({ window, timeZone }));
      expect(reads).toEqual([
        { window: losAngelesWindow, timeZone: 'America/Los_Angeles' },
        { window: tokyoWindow, timeZone: 'Asia/Tokyo' },
      ]);
      ctx.pendingTools[0].resolve(toolCalls(20));
      ctx.pendingTools[1].resolve(toolCalls(10));
      await Promise.resolve();
      await Promise.resolve();
      expect(tools('Asia/Tokyo')?.tools).toEqual(toolCalls(10));
      expect(tools('America/Los_Angeles')?.tools).toEqual(toolCalls(20));
    } finally {
      process.env.TZ = previousZone;
    }
  });

  test('a custom range reads its own inclusive local days', async () => {
    const ctx = setup();
    void ctx.store.getState().load({ range: { start: '2026-03-01', end: '2026-03-31' }, projectDirectory: null });
    expect(ctx.pending[0].query).toEqual({
      from: new Date(2026, 2, 1).getTime(),
      to: new Date(2026, 3, 1).getTime(),
      timeZone: 'UTC',
    });
  });

  test('a runtime switch clears the cache and drops reads in flight', async () => {
    const ctx = setup();
    const a = ctx.store.getState().load(A);
    ctx.store.getState().reset();
    ctx.setRuntime('runtime-b');
    ctx.pending[0].resolve(report(9));
    await a;
    expect(ctx.store.getState().entries).toEqual({});
  });
});

describe('today across local midnight', () => {
  const TODAY: UsageStatsRequest = { range: '1d', projectDirectory: null };
  const lateEvening = new Date(2026, 10, 7, 23, 59).getTime();
  const afterMidnight = new Date(2026, 10, 8, 0, 1).getTime();

  const loadedToday = async () => {
    const ctx = setup(lateEvening);
    const read = ctx.store.getState().load(TODAY);
    ctx.pending[0].resolve(report(3));
    await read;
    return ctx;
  };

  test('stays cached within the day', async () => {
    const ctx = await loadedToday();
    ctx.setNow(lateEvening + 30_000);
    await ctx.store.getState().load(TODAY);
    expect(ctx.pending).toHaveLength(1);
  });

  test('a report from before midnight leaves the screen and is read again', async () => {
    const ctx = await loadedToday();
    ctx.setNow(afterMidnight);
    const read = ctx.store.getState().load(TODAY);
    expect(ctx.pending).toHaveLength(2);
    expect(entry(ctx, TODAY)).toEqual({ stats: null, fetchedAt: null, loading: true, error: null });

    ctx.pending[1].resolve(report(1));
    await read;
    expect(entry(ctx, TODAY)).toEqual({ stats: report(1), fetchedAt: afterMidnight, loading: false, error: null });

    await ctx.store.getState().load(TODAY);
    expect(ctx.pending).toHaveLength(2);
  });

  test('a failed read after midnight is an error and never yesterday\'s totals', async () => {
    const ctx = await loadedToday();
    ctx.setNow(afterMidnight);
    const read = ctx.store.getState().load(TODAY);
    ctx.pending[1].reject(new Error('offline'));
    await read;
    expect(entry(ctx, TODAY)).toEqual({ stats: null, fetchedAt: null, loading: false, error: 'offline' });

    await ctx.store.getState().load(TODAY);
    expect(ctx.pending).toHaveLength(2);
  });

  test('a failed forced refresh after midnight does not keep yesterday either', async () => {
    const ctx = await loadedToday();
    ctx.setNow(afterMidnight);
    const read = ctx.store.getState().load(TODAY, { force: true });
    ctx.pending[1].reject(new Error('offline'));
    await read;
    expect(entry(ctx, TODAY)?.stats).toBeNull();
  });

  test('a read that crosses midnight counts as the day it started', async () => {
    const ctx = setup(lateEvening);
    const read = ctx.store.getState().load(TODAY);
    ctx.setNow(afterMidnight);
    ctx.pending[0].resolve(report(3));
    await read;

    void ctx.store.getState().load(TODAY);
    expect(ctx.pending).toHaveLength(2);
    expect(entry(ctx, TODAY)?.stats).toBeNull();
  });

  test('tool calls of the old day go with its report', async () => {
    const ctx = await loadedToday();
    const tools = ctx.store.getState().loadTools(TODAY);
    ctx.pendingTools[0].resolve(toolCalls(7));
    await tools;

    ctx.setNow(afterMidnight);
    const read = ctx.store.getState().load(TODAY);
    expect(ctx.store.getState().toolEntries[usageStatsKey('runtime-a', TODAY, 'UTC')]).toBeUndefined();
    ctx.pending[1].resolve({ ...report(1), range: { from: 300, to: 400 } });
    await read;
    expect(ctx.pendingTools[1].window).toEqual({ from: 300, to: 400 });
  });

  test('a tool read of the old day that finishes last leaves the new day\'s tool calls', async () => {
    const ctx = await loadedToday();
    const oldTools = ctx.store.getState().loadTools(TODAY);

    ctx.setNow(afterMidnight);
    const read = ctx.store.getState().load(TODAY);
    ctx.pending[1].resolve(report(1));
    await read;
    ctx.pendingTools[1].resolve(toolCalls(1));
    await Promise.resolve();
    await Promise.resolve();

    ctx.pendingTools[0].resolve(toolCalls(999));
    await oldTools;
    expect(ctx.store.getState().toolEntries[usageStatsKey('runtime-a', TODAY, 'UTC')]).toEqual({ tools: toolCalls(1), loading: false, error: null });
  });

  test('a tool read of the old day that fails does not block the new day\'s tool calls', async () => {
    const ctx = await loadedToday();
    const oldTools = ctx.store.getState().loadTools(TODAY);

    ctx.setNow(afterMidnight);
    const read = ctx.store.getState().load(TODAY);
    ctx.pendingTools[0].reject(new Error('offline'));
    await oldTools;
    expect(ctx.store.getState().toolEntries[usageStatsKey('runtime-a', TODAY, 'UTC')]).toBeUndefined();

    ctx.pending[1].resolve(report(1));
    await read;
    expect(ctx.pendingTools).toHaveLength(2);
  });

  test('other ranges keep their report after midnight', async () => {
    const ctx = setup(lateEvening);
    const read = ctx.store.getState().load(A);
    ctx.pending[0].resolve(report(3));
    await read;

    ctx.setNow(afterMidnight);
    await ctx.store.getState().load(A);
    expect(ctx.pending).toHaveLength(1);
    expect(entry(ctx, A)?.stats).toEqual(report(3));
  });

  test('an open Today page checks every minute and when it becomes visible', async () => {
    const dom = new Window({ url: 'http://localhost' });
    const globals = { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true };
    const originals = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    jest.useFakeTimers();
    const root = createRoot(document.createElement('div'));
    let checks = 0;
    const load = () => { checks += 1; };
    const Page = ({ enabled }: { enabled: boolean }) => { useTodayRollover(enabled, load); return null; };
    const becomeVisible = () => dom.document.dispatchEvent(new dom.Event('visibilitychange'));
    try {
      await act(async () => root.render(<Page enabled={false} />));
      jest.advanceTimersByTime(60_000);
      becomeVisible();
      expect(checks).toBe(0);

      await act(async () => root.render(<Page enabled />));
      jest.advanceTimersByTime(60_000);
      expect(checks).toBe(1);
      becomeVisible();
      expect(checks).toBe(2);

      await act(async () => root.render(<Page enabled={false} />));
      jest.advanceTimersByTime(60_000);
      becomeVisible();
      expect(checks).toBe(2);
    } finally {
      await act(async () => root.unmount());
      jest.useRealTimers();
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });
});

describe('tool calls on request', () => {
  const tools = (ctx: ReturnType<typeof setup>, request: UsageStatsRequest) =>
    ctx.store.getState().toolEntries[usageStatsKey('runtime-a', request, 'UTC')];

  const loaded = async (ctx: ReturnType<typeof setup>, request: UsageStatsRequest, stats: UsageStats) => {
    const read = ctx.store.getState().load(request);
    ctx.pending.at(-1)!.resolve(stats);
    await read;
  };

  test('the report alone never asks for tool calls', async () => {
    const ctx = setup();
    await loaded(ctx, A, report(3));
    expect(ctx.pendingTools).toHaveLength(0);
  });

  test('counts tool calls over the window of the report on screen', async () => {
    const ctx = setup();
    await loaded(ctx, A, { ...report(3), range: { from: 100, to: 200 } });
    const read = ctx.store.getState().loadTools(A);
    expect(ctx.pendingTools[0].window).toEqual({ from: 100, to: 200 });
    ctx.pendingTools[0].resolve(toolCalls(7));
    await read;
    expect(tools(ctx, A)).toEqual({ tools: toolCalls(7), loading: false, error: null });
  });

  test('a failed read keeps the report and never becomes zero calls', async () => {
    const ctx = setup();
    await loaded(ctx, A, report(3));
    const read = ctx.store.getState().loadTools(A);
    ctx.pendingTools[0].reject(new Error('scan failed'));
    await read;
    expect(tools(ctx, A)).toEqual({ tools: null, loading: false, error: 'scan failed' });
    expect(entry(ctx, A)?.stats).toEqual(report(3));
    expect(entry(ctx, A)?.error).toBeNull();
  });

  test('once asked for, a refreshed report brings fresh tool calls for its new window', async () => {
    const ctx = setup();
    await loaded(ctx, A, report(3));
    const first = ctx.store.getState().loadTools(A);
    ctx.pendingTools[0].resolve(toolCalls(1));
    await first;

    const refresh = ctx.store.getState().load(A, { force: true });
    ctx.pending[1].resolve({ ...report(4), range: { from: 300, to: 400 } });
    await refresh;
    expect(ctx.pendingTools).toHaveLength(2);
    expect(ctx.pendingTools[1].window).toEqual({ from: 300, to: 400 });
  });

  test('a runtime switch drops tool reads in flight', async () => {
    const ctx = setup();
    await loaded(ctx, A, report(3));
    const read = ctx.store.getState().loadTools(A);
    ctx.store.getState().reset();
    ctx.pendingTools[0].resolve(toolCalls(5));
    await read;
    expect(ctx.store.getState().toolEntries).toEqual({});
  });
});
