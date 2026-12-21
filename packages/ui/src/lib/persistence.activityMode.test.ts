import { expect, test } from 'bun:test';

import type { RuntimeAPIs, SettingsPayload } from '@/lib/api/types';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { loadDesktopSettings, updateDesktopSettings } from './persistence';

test('stores the earlier replies choice even when it equals the value read from a removed mode', async () => {
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });
  const saved: Array<Partial<SettingsPayload>> = [];
  const settings: RuntimeAPIs['settings'] = {
    load: async () => ({ settings: { keepEarlierReplies: true, fontSize: 15 }, source: 'web' }),
    save: async (changes) => {
      saved.push(changes);
      return { ...changes };
    },
  };
  registerRuntimeAPIs(Object.assign(Object.create(null), { settings }));
  await loadDesktopSettings();

  await updateDesktopSettings({ keepEarlierReplies: true, fontSize: 15 });
  expect(saved).toEqual([{ keepEarlierReplies: true }]);
});
