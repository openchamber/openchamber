import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const dom = new Window({ url: 'https://localhost/' });
const listeners = new Map<string, (event: { isActive: boolean }) => void>();
let markRegistered = () => {};
const registered = new Promise<void>((resolve) => { markRegistered = resolve; });
const Capacitor = {
  PluginHeaders: [{ name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] }],
  nativeCallback: (_plugin: string, _method: string, options: { eventName: string }, listener: (event: { isActive: boolean }) => void) => {
    listeners.set(options.eventName, listener);
    if (options.eventName === 'appStateChange') markRegistered();
    return Promise.resolve(options.eventName);
  },
  nativePromise: async () => undefined,
};
Object.assign(globalThis, { window: dom, document: dom.document, Capacitor, IS_REACT_ACT_ENVIRONMENT: true });
const { useNativeMobileLifecycle } = await import('./mobileNativeChrome');
const { isAppInBackground } = await import('@/lib/appActivity');
Object.assign(dom, { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } });

let visibility = 'visible';
Object.defineProperty(dom.document, 'visibilityState', { configurable: true, get: () => visibility });
const show = (next: 'visible' | 'hidden') => {
  visibility = next;
  dom.document.dispatchEvent(new dom.Event('visibilitychange'));
};

afterEach(() => dom.happyDOM.close());

test('a page shown while the app stays in the background is not a return to the app', async () => {
  let resumes = 0;
  const onResume = () => { resumes += 1; };
  const Probe = () => {
    useNativeMobileLifecycle(onResume);
    return null;
  };
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(<Probe />));
  await registered;

  listeners.get('appStateChange')?.({ isActive: false });
  show('hidden');
  show('visible');
  expect(isAppInBackground()).toBe(true);
  show('hidden');
  expect(resumes).toBe(0);

  show('visible');
  listeners.get('appStateChange')?.({ isActive: true });
  expect(isAppInBackground()).toBe(false);
  expect(resumes).toBe(1);
  await act(async () => root.unmount());
});
