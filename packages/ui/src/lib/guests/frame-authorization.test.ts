import { expect, test } from 'bun:test';

import { getRuntimeKey } from '@/lib/runtime-switch';

import { guestFrameAuthorization } from './frame-authorization';
import { useGuestsStore } from './store';
import type { InstalledGuest } from './types';

test('an owning frame loses asset authorization when its installation or runtime changes', () => {
  const previous = useGuestsStore.getState();
  const runtimeKey = getRuntimeKey();
  const guest: InstalledGuest = {
    id: 'demo', name: 'Demo', icon: 'window', storageId: 'first', version: '1', entry: 'panel.html',
    capabilities: { requested: ['files'], granted: ['files'] },
  };
  try {
    useGuestsStore.setState({ runtimeKey, status: 'ready', guests: [guest] });
    const owner = guestFrameAuthorization(guest, guest.id, runtimeKey);
    expect(owner.currentGuest()).toBe(guest);
    expect(owner.authorized()).toBe(true);
    useGuestsStore.setState({ guests: [{ ...guest, enabled: false }] });
    expect(owner.authorized()).toBe(false);
    useGuestsStore.setState({ guests: [{ ...guest, capabilities: { requested: ['files'], granted: [] } }] });
    expect(owner.authorized()).toBe(false);
    useGuestsStore.setState({ guests: [{ ...guest, storageId: 'second' }] });
    expect(owner.authorized()).toBe(false);
    useGuestsStore.setState({ guests: [{ ...guest, origins: ['https://changed.test'] }] });
    expect(owner.authorized()).toBe(false);
    useGuestsStore.setState({ guests: [guest], status: 'loading' });
    expect(owner.authorized()).toBe(false);
    useGuestsStore.setState({ guests: [guest], status: 'ready', runtimeKey: 'another-runtime' });
    expect(owner.authorized()).toBe(false);
    expect(guestFrameAuthorization(guest, 'different', runtimeKey).authorized()).toBe(false);
  } finally {
    useGuestsStore.setState(previous);
  }
});
