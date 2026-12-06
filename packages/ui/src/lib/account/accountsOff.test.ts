import { afterEach, describe, expect, test } from 'bun:test';


const store = new Map<string, string>();
const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); }, clear: () => store.clear() };
if (typeof window === 'undefined') Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { localStorage }) });

const { readStatus } = await import('./serverAccount');
const { accountApiOriginOf, phoneAccountApiUrl, setPhoneAccountSwitch } = await import('./phoneAccountSwitch');

afterEach(() => window.localStorage.clear());

describe('accounts off', () => {
  test('a server that answers the account status 404 not_launched reads as accounts not available, not as a failure', async () => {
    const answer = new Response(JSON.stringify({ error: 'Accounts are not available on this server', code: 'not_launched' }), { status: 404 });
    expect(await readStatus(answer)).toEqual({ available: false, reason: 'not_launched' });
  });

  test('a phone built without an account API stays off until a link turns it on, and the link can turn it off again', () => {
    expect(phoneAccountApiUrl()).toBeNull();
    expect(setPhoneAccountSwitch('https://api-staging.openchamber.dev/v1')).toBe(true);
    expect(phoneAccountApiUrl()).toBe('https://api-staging.openchamber.dev');
    expect(setPhoneAccountSwitch('https://api-staging.openchamber.dev')).toBe(false);
    expect(setPhoneAccountSwitch(null)).toBe(true);
    expect(phoneAccountApiUrl()).toBeNull();
  });

  test('the switch takes only https hosts of openchamber.dev', () => {
    expect(accountApiOriginOf('https://api.openchamber.dev')).toBe('https://api.openchamber.dev');
    expect(accountApiOriginOf('http://api-staging.openchamber.dev')).toBeNull();
    expect(accountApiOriginOf('https://openchamber.dev.evil.example')).toBeNull();
    expect(accountApiOriginOf('https://user:pw@api.openchamber.dev')).toBeNull();
    expect(setPhoneAccountSwitch('https://evil.example')).toBe(false);
    expect(phoneAccountApiUrl()).toBeNull();
  });
});
