import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useUIStore } from '@/stores/useUIStore';
import { usePushVisibilityBeacon } from './usePushVisibilityBeacon';

type VisibilityPayload = { visible: boolean; platform?: string; clientId?: string; desktopActive?: boolean };
type DesktopIdleState = { state: 'active' | 'idle' | 'locked' | 'unknown'; active: boolean };

let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let location: PropertyDescriptor | undefined;
let visibilityCalls: VisibilityPayload[];

const Beacon = ({ enabled = true }: { enabled?: boolean }) => {
  usePushVisibilityBeacon({ enabled });
  return null;
};

const mount = async (enabled = true) => {
  await act(async () => root.render(<Beacon enabled={enabled} />));
};
const setFocus = (value: boolean) =>
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => value });
const fire = async (type: string) => {
  await act(async () => {
    window.dispatchEvent(new Event(type));
  });
};
const fireSystemIdle = async (active: boolean) => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent('openchamber:system-idle-state', { detail: { active } }));
  });
};
const fireSystemIdleState = async (detail: { state: DesktopIdleState['state']; active: boolean; reason: string }) => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent('openchamber:system-idle-state', { detail }));
  });
};
const flush = async () => {
  await act(async () => {
    for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
  });
};
const useElectronDesktop = (read: () => Promise<DesktopIdleState>, suppress = true) => {
  useUIStore.getState().setSuppressMobilePushWhileDesktopActive(suppress);
  Reflect.set(window, '__OPENCHAMBER_ELECTRON__', { runtime: 'electron' });
  Reflect.set(window, '__OPENCHAMBER_DESKTOP__', { invoke: () => read() });
};
const captureHeartbeat = () => {
  const interval = spyOn(window, 'setInterval');
  return {
    restore: () => interval.mockRestore(),
    beat: async () => {
      const callback = interval.mock.calls[0]?.[0];
      if (!(callback instanceof Function)) throw new Error('Expected heartbeat interval callback');
      await act(async () => {
        callback();
        await Promise.resolve();
      });
    },
  };
};

beforeEach(() => {
  dom = installHookTestDom();
  location = Object.getOwnPropertyDescriptor(window, 'location');
  Object.defineProperty(window, 'location', { configurable: true, value: { protocol: 'http:' } });
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true });
  visibilityCalls = [];
  const setVisibility = async (payload: VisibilityPayload) => {
    visibilityCalls.push(payload);
    return { ok: true as const };
  };
  Reflect.set(window, '__OPENCHAMBER_RUNTIME_APIS__', { push: { setVisibility } });
  root = createRoot(dom.container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useUIStore.getState().setSuppressMobilePushWhileDesktopActive(false);
  Reflect.deleteProperty(window, '__OPENCHAMBER_RUNTIME_APIS__');
  Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
  Reflect.deleteProperty(window, '__OPENCHAMBER_DESKTOP__');
  Reflect.deleteProperty(document, 'visibilityState');
  Reflect.deleteProperty(document, 'hasFocus');
  if (location) Object.defineProperty(window, 'location', location);
  else Reflect.deleteProperty(window, 'location');
  dom.restore();
});

test('sends one stable client id across focus, blur, and heartbeat', async () => {
  const interval = spyOn(window, 'setInterval');
  try {
    await mount();

    const [initial] = visibilityCalls;
    expect(initial.visible).toBe(true);
    expect(initial.platform).toBe('web');
    expect(initial.desktopActive).toBeUndefined();
    expect(typeof initial.clientId).toBe('string');
    expect((initial.clientId ?? '').length).toBeGreaterThan(0);

    setFocus(false);
    await fire('blur');
    setFocus(true);
    await fire('focus');

    const heartbeat = interval.mock.calls[0]?.[0];
    if (typeof heartbeat !== 'function') {
      throw new Error('Expected heartbeat interval callback');
    }
    await act(async () => {
      heartbeat();
    });

    expect(visibilityCalls.map((payload) => payload.visible)).toEqual([true, false, true, true]);
    expect(new Set(visibilityCalls.map((payload) => payload.clientId)).size).toBe(1);
  } finally {
    interval.mockRestore();
  }
});

test('keeps the focus-only beacon when desktop activity suppression is off', async () => {
  const read = spyOn({ idle: async (): Promise<DesktopIdleState> => ({ state: 'active', active: true }) }, 'idle');
  useElectronDesktop(read, false);
  await mount();
  expect(visibilityCalls.at(-1)).toMatchObject({ visible: true, platform: 'desktop' });
  setFocus(false);
  await fire('blur');
  expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, platform: 'desktop' });
  expect(visibilityCalls.every((payload) => payload.desktopActive === undefined)).toBe(true);
  expect(read).not.toHaveBeenCalled();
});

test('reports an active unfocused desktop and renews it on the heartbeat', async () => {
  useElectronDesktop(async () => ({ state: 'active', active: true }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();
    expect(visibilityCalls[0]).toMatchObject({ visible: true, platform: 'desktop', desktopActive: true });

    setFocus(false);
    await fire('blur');
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: true });

    await heartbeat.beat();
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: true });
    expect(visibilityCalls.filter((payload) => payload.visible === false)).toHaveLength(2);
  } finally {
    heartbeat.restore();
  }
});

test('sends idle once and does not repeat it every heartbeat', async () => {
  useElectronDesktop(async () => ({ state: 'idle', active: false }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();
    setFocus(false);
    await fire('blur');
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: false });

    const count = visibilityCalls.length;
    await heartbeat.beat();
    await flush();
    expect(visibilityCalls).toHaveLength(count);
  } finally {
    heartbeat.restore();
  }
});

test('reports a focused desktop hidden on lock and visible again on unlock', async () => {
  useElectronDesktop(async () => ({ state: 'active', active: true }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();

    await fireSystemIdle(false);
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: false });

    await fireSystemIdle(true);
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: true, desktopActive: true });
  } finally {
    heartbeat.restore();
  }
});

test('recovers on the heartbeat when there is no unlock event and the window stays unfocused', async () => {
  let state: DesktopIdleState = { state: 'locked', active: false };
  useElectronDesktop(async () => state);
  const heartbeat = captureHeartbeat();
  try {
    setFocus(false);
    await mount();
    await fireSystemIdleState({ ...state, reason: 'lock-screen' });
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: false });

    state = { state: 'active', active: true };
    await heartbeat.beat();
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: true });
  } finally {
    heartbeat.restore();
  }
});

test('reports an inactive desktop when the page unloads', async () => {
  useElectronDesktop(async () => ({ state: 'active', active: true }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();
    await fire('pagehide');
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: false });
  } finally {
    heartbeat.restore();
  }
});

test('ignores an idle result that arrives after the beacon is disabled', async () => {
  let resolveIdle!: (state: DesktopIdleState) => void;
  useElectronDesktop(() => new Promise((resolve) => { resolveIdle = resolve; }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();
    setFocus(false);
    await fire('blur');
    const count = visibilityCalls.length;

    await act(async () => root.render(<Beacon enabled={false} />));
    await act(async () => {
      resolveIdle({ state: 'idle', active: false });
      await Promise.resolve();
    });
    await flush();
    expect(visibilityCalls).toHaveLength(count);
  } finally {
    heartbeat.restore();
  }
});

test('ignores an idle result that arrives after the window refocused', async () => {
  let resolveIdle!: (state: DesktopIdleState) => void;
  useElectronDesktop(() => new Promise((resolve) => { resolveIdle = resolve; }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();

    setFocus(false);
    await fire('blur');
    setFocus(true);
    await fire('focus');
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: true, desktopActive: true });

    await act(async () => {
      resolveIdle({ state: 'idle', active: false });
      await Promise.resolve();
    });
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: true, desktopActive: true });
  } finally {
    heartbeat.restore();
  }
});

test('resumes the activity report after suspend when the machine becomes active', async () => {
  let idleActive = false;
  useElectronDesktop(async () => ({ state: idleActive ? 'active' : 'idle', active: idleActive }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();
    setFocus(false);
    await fire('blur');
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: false });

    await fireSystemIdleState({ state: 'locked', active: false, reason: 'suspend' });
    const count = visibilityCalls.length;
    await fireSystemIdleState({ state: 'idle', active: false, reason: 'resume' });
    await flush();
    expect(visibilityCalls).toHaveLength(count);

    idleActive = true;
    await heartbeat.beat();
    await flush();
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: true });
  } finally {
    heartbeat.restore();
  }
});

test('reports the desktop visible when the window regains focus after a lock', async () => {
  useElectronDesktop(async () => ({ state: 'active', active: true }));
  const heartbeat = captureHeartbeat();
  try {
    await mount();

    await fireSystemIdleState({ state: 'locked', active: false, reason: 'lock-screen' });
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: false, desktopActive: false });

    setFocus(true);
    await fire('focus');
    expect(visibilityCalls.at(-1)).toMatchObject({ visible: true, desktopActive: true });
  } finally {
    heartbeat.restore();
  }
});
