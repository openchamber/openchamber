import { afterEach, describe, expect, test } from 'bun:test';

const store = new Map<string, string>();
const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); }, clear: () => store.clear() };
if (typeof window === 'undefined') Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { localStorage }) });

// OpenChamber sets these for the sessions it runs, and the built-in address is read on import.
delete process.env.OPENCHAMBER_ACCOUNT_API_URL;
delete process.env.OPENCHAMBER_ACCOUNT_RELAY_URL;

const { readStatus } = await import('./serverAccount');
const { accountApiOriginOf, phoneAccountApiUrl, phoneAccountRelayUrl, setPhoneAccountSwitch } = await import('./phoneAccountSwitch');

const API = 'https://api.example.openchamber.dev';
const RELAY = 'https://relay.example.openchamber.dev';

afterEach(() => window.localStorage.clear());

describe('accounts off', () => {
  test('a server that answers the account status 404 not_launched reads as accounts not available, not as a failure', async () => {
    const answer = new Response(JSON.stringify({ error: 'Accounts are not available on this server', code: 'not_launched' }), { status: 404 });
    expect(await readStatus(answer)).toEqual({ available: false, reason: 'not_launched' });
  });

  test('a phone built without an account API stays off until a link turns it on, and the link can turn it off again', () => {
    expect(phoneAccountApiUrl()).toBeNull();
    expect(setPhoneAccountSwitch(`${API}/v1`)).toBe(true);
    expect(phoneAccountApiUrl()).toBe(API);
    expect(phoneAccountRelayUrl(API)).toBeNull();
    expect(setPhoneAccountSwitch(API)).toBe(false);
    expect(setPhoneAccountSwitch(API, `${RELAY}/pages`)).toBe(true);
    expect(phoneAccountRelayUrl(API)).toBe(RELAY);
    expect(phoneAccountRelayUrl('https://api.openchamber.dev')).toBeNull();
    expect(setPhoneAccountSwitch(`${API}/v1`, RELAY)).toBe(false);
    expect(setPhoneAccountSwitch(null)).toBe(true);
    expect(phoneAccountApiUrl()).toBeNull();
    expect(phoneAccountRelayUrl(API)).toBeNull();
  });

  test('the switch takes only https hosts of openchamber.dev', () => {
    expect(accountApiOriginOf('https://api.openchamber.dev')).toBe('https://api.openchamber.dev');
    expect(accountApiOriginOf('http://api.example.openchamber.dev')).toBeNull();
    expect(accountApiOriginOf('https://openchamber.dev.evil.example')).toBeNull();
    expect(accountApiOriginOf('https://user:pw@api.openchamber.dev')).toBeNull();
    expect(setPhoneAccountSwitch('https://evil.example')).toBe(false);
    expect(setPhoneAccountSwitch(API, 'https://relay.example.test')).toBe(false);
    expect(setPhoneAccountSwitch(API, 'https://user:pw@relay.example.openchamber.dev')).toBe(false);
    expect(setPhoneAccountSwitch('https://api.openchamber.dev', RELAY)).toBe(false);
    expect(phoneAccountApiUrl()).toBeNull();
  });
});
