import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import type { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import {
  subscribeWorktreeTopologyRevalidation,
  type WorktreeTopologyRevalidationDeps,
} from './worktreeTopologyRevalidation';

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const fakeWindow = new EventTarget();
const fakeDocument = Object.assign(new EventTarget(), { visibilityState: 'visible' });
Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
afterAll(() => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
});

type OpenChamberEventListener = Parameters<typeof subscribeOpenchamberEvents>[0];

describe('subscribeWorktreeTopologyRevalidation', () => {
  let requests = 0;
  const forces: boolean[] = [];
  let runtimeKey = 'runtime-a';
  let emit: OpenChamberEventListener = () => {};
  let now = 1_000_000;
  let unsubscribe: () => void = () => {};

  const deps: WorktreeTopologyRevalidationDeps = {
    subscribeEvents: (listener) => {
      emit = listener;
      return () => { emit = () => {}; };
    },
    getRuntimeKey: () => runtimeKey,
    now: () => now,
  };

  beforeEach(() => {
    unsubscribe();
    requests = 0;
    forces.length = 0;
    runtimeKey = 'runtime-a';
    fakeDocument.visibilityState = 'visible';
    unsubscribe = subscribeWorktreeTopologyRevalidation((force) => {
      requests += 1;
      forces.push(force === true);
    }, 'runtime-a', deps);
    now += 60_000;
  });
  afterAll(() => {
    unsubscribe();
  });

  const hide = () => {
    fakeDocument.visibilityState = 'hidden';
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    fakeDocument.visibilityState = 'visible';
  };

  for (const signal of ['online', 'openchamber:system-resume']) {
    test(`re-lists the worktrees on ${signal}`, () => {
      fakeWindow.dispatchEvent(new Event(signal));
      expect(requests).toBe(1);
      expect(forces).toEqual([true]);
    });
  }

  for (const signal of ['focus', 'pageshow']) {
    test(`re-lists the worktrees on ${signal} after the window was hidden`, () => {
      hide();
      fakeWindow.dispatchEvent(new Event(signal));
      expect(requests).toBe(1);
      expect(forces).toEqual([true]);
    });

    test(`an ordinary ${signal} without a hide or a reconnect does not re-list`, () => {
      fakeWindow.dispatchEvent(new Event(signal));
      expect(requests).toBe(0);
    });
  }

  test('re-lists the worktrees when the window becomes visible, and not when it hides', () => {
    fakeDocument.visibilityState = 'hidden';
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    expect(requests).toBe(0);

    fakeDocument.visibilityState = 'visible';
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    expect(requests).toBe(1);
  });

  test('one return firing several signals is one read; a later return reads again', () => {
    hide();
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    fakeWindow.dispatchEvent(new Event('focus'));
    fakeWindow.dispatchEvent(new Event('pageshow'));
    fakeWindow.dispatchEvent(new Event('openchamber:system-resume'));
    expect(requests).toBe(1);

    now += 2_000;
    hide();
    fakeWindow.dispatchEvent(new Event('focus'));
    expect(requests).toBe(2);
  });

  test('a second hide and return inside the throttle window reads again', () => {
    hide();
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    fakeWindow.dispatchEvent(new Event('focus'));
    expect(requests).toBe(1);

    now += 500;
    hide();
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    fakeWindow.dispatchEvent(new Event('focus'));
    expect(requests).toBe(2);
    expect(forces).toEqual([true, true]);
  });

  test('coming back online reads even right after a read made while still offline', () => {
    fakeWindow.dispatchEvent(new Event('openchamber:system-resume'));
    fakeWindow.dispatchEvent(new Event('online'));
    expect(requests).toBe(2);
  });

  test('a window of another runtime does not read, and an unsubscribed one stops', () => {
    runtimeKey = 'runtime-b';
    fakeWindow.dispatchEvent(new Event('openchamber:system-resume'));
    emit({ type: 'event-stream-ready', connectionId: 'connection-2' });
    expect(requests).toBe(0);

    runtimeKey = 'runtime-a';
    unsubscribe();
    fakeWindow.dispatchEvent(new Event('openchamber:system-resume'));
    emit({ type: 'event-stream-ready', connectionId: 'connection-3' });
    expect(requests).toBe(0);
  });

  test('re-lists the worktrees when the stream reconnects', () => {
    emit({ type: 'event-stream-ready', connectionId: 'connection-2' });
    expect(requests).toBe(1);
    expect(forces).toEqual([true]);
  });

  test('a reconnect right after a return still reads', () => {
    fakeWindow.dispatchEvent(new Event('openchamber:system-resume'));
    emit({ type: 'event-stream-ready', connectionId: 'connection-2' });
    expect(requests).toBe(2);
  });

  test('a ready event while hidden reads on the first visible return, once', () => {
    fakeDocument.visibilityState = 'hidden';
    emit({ type: 'event-stream-ready', connectionId: 'connection-2' });
    expect(requests).toBe(0);

    fakeDocument.visibilityState = 'visible';
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    fakeWindow.dispatchEvent(new Event('focus'));
    fakeWindow.dispatchEvent(new Event('openchamber:system-resume'));
    expect(requests).toBe(1);
    expect(forces).toEqual([true]);
  });

  test('a hidden reconnect followed by a quick return still gives one fresh read', () => {
    fakeWindow.dispatchEvent(new Event('openchamber:system-resume'));
    expect(requests).toBe(1);

    now += 500;
    fakeDocument.visibilityState = 'hidden';
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    emit({ type: 'event-stream-ready', connectionId: 'connection-2' });

    now += 500;
    fakeDocument.visibilityState = 'visible';
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    fakeWindow.dispatchEvent(new Event('focus'));
    fakeWindow.dispatchEvent(new Event('pageshow'));
    expect(requests).toBe(2);
    expect(forces).toEqual([true, true]);
  });
});
