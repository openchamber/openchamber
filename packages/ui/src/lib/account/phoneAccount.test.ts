import { afterEach, describe, expect, test } from 'bun:test';

const secureReads: string[] = [];
const secureWrites: string[] = [];
const listenerTypes: string[] = [];

const storage = new Map<string, string>();
const localStorage = { getItem: (key: string) => { if (key.includes('openchamber-account')) secureReads.push(key); return storage.get(key) ?? null; }, setItem: (key: string, value: string) => { if (key.includes('openchamber-account')) secureWrites.push(key); storage.set(key, value); }, removeItem: (key: string) => { storage.delete(key); }, clear: () => storage.clear() };
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage });
Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { localStorage, location: { protocol: 'capacitor:', href: 'capacitor://localhost/', origin: 'capacitor://localhost' }, setTimeout, clearTimeout, setInterval, clearInterval }) });
Object.defineProperty(globalThis, 'document', { configurable: true, value: {
  visibilityState: 'visible',
  addEventListener: (type: string) => { listenerTypes.push(type); },
  removeEventListener: () => undefined,
} });

const { createPhoneAccountBackend } = await import('./phoneAccount');
const { setPhoneAccountSwitch } = await import('./phoneAccountSwitch');

const backend = () => createPhoneAccountBackend({
  keys: async () => { throw new Error('keys must not be read while accounts are off'); },
  enterprise: { known: () => true, confirm: async () => true },
  notificationsEnabled: () => true,
});

afterEach(() => {
  secureReads.length = 0;
  secureWrites.length = 0;
  listenerTypes.length = 0;
  storage.clear();
});

describe('phone accounts switched off', () => {
  test('report accounts not available without touching the keychain, even under enterprise policy', async () => {
    setPhoneAccountSwitch(null);
    const off = backend();
    expect(await off.load()).toEqual({ available: false, reason: 'not_launched' });
    expect(await off.refresh()).toEqual({ available: false, reason: 'not_launched' });
    expect(await off.deviceIds?.()).toEqual([]);
    expect(await off.avatar('acc_1')).toBeNull();
    expect(secureReads).toEqual([]);
    expect(secureWrites).toEqual([]);
    expect(storage.has('openchamber.account.installed')).toBe(false);
  });

  test('start no foreground check and no revalidation timer', () => {
    setPhoneAccountSwitch(null);
    const stop = backend().subscribe(() => undefined, () => undefined);
    expect(listenerTypes).toEqual([]);
    stop();
  });

  test('once a link turns them on, the backend reads the phone\'s accounts', async () => {
    expect(setPhoneAccountSwitch('https://api.example.openchamber.dev')).toBe(true);
    await backend().load();
    expect(secureReads.length).toBeGreaterThan(0);
  });
});
