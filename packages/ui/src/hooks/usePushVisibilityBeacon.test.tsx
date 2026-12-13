import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { usePushVisibilityBeacon } from './usePushVisibilityBeacon';

type VisibilityPayload = { visible: boolean; platform?: string; clientId?: string };

let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let location: PropertyDescriptor | undefined;
let visibilityCalls: VisibilityPayload[];

const Beacon = () => {
  usePushVisibilityBeacon();
  return null;
};

const mount = async () => {
  await act(async () => root.render(<Beacon />));
};
const setFocus = (value: boolean) =>
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => value });
const fire = async (type: string) => {
  await act(async () => {
    window.dispatchEvent(new Event(type));
  });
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
  Reflect.deleteProperty(window, '__OPENCHAMBER_RUNTIME_APIS__');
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
