import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { RuntimeAPIs, SettingsPayload } from '@/lib/api/types';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';
import { syncDesktopSettings, updateDesktopSettings } from './persistence';

const dom = new Window({ url: 'http://localhost' });
const globals = {
  window: dom, document: dom.document, localStorage: dom.localStorage, CustomEvent: dom.CustomEvent, Event: dom.Event,
  fetch: async () => new Response(null, { status: 503 }),
};
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries(globals)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const markers = { draftStartersCraftGoalAdded: true, draftStartersScheduleTaskAdded: true };
const connect = (host: string, load: () => Promise<SettingsPayload>) => {
  switchRuntimeEndpoint({ apiBaseUrl: `https://${host}.example`, runtimeKey: host });
  const settings: RuntimeAPIs['settings'] = {
    load: async () => ({ settings: await load(), source: 'web' }),
    save: async (changes) => ({ ...changes }),
  };
  registerRuntimeAPIs(Object.assign(Object.create(null), { settings }));
};
const shown = () => useUIStore.getState().fileEditorLineBlame;

test('line blame is off on a host that never saved it, and only a successful full read says so', async () => {
  connect('blame-on', async () => ({ ...markers, fileEditorLineBlame: true }));
  await syncDesktopSettings();
  expect(shown()).toBe(true);

  await updateDesktopSettings({ fontSize: 17 });
  expect(shown()).toBe(true);

  connect('blame-down', async () => { throw new Error('offline'); });
  await syncDesktopSettings().catch(() => undefined);
  expect(shown()).toBe(true);

  connect('blame-unset', async () => markers);
  await syncDesktopSettings();
  expect(shown()).toBe(false);
});
