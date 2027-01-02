import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/** The real hook, stores and settings sync. Only the network, the keychain and the push plugin are stubbed. */

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
const secrets = new Map<string, string>();
const switches: Record<string, boolean | undefined> = {};
const unreachable = new Set<string>();
/** A removal from this server stays open until the promise resolves. */
const held = new Map<string, Promise<void>>();
let pushCalls: string[] = [];
let activity = 0;
let permission = 'granted';

const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  activity += 1;
  const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
  const server = url.hostname.split('.')[0];
  if (url.pathname === '/health') return Response.json({ status: 'ok', serverId: server });
  if (url.pathname === '/api/config/settings') return Response.json({ nativeNotificationsEnabled: switches[server] });
  if (url.pathname === '/api/push/apns-token') {
    pushCalls.push(`${init?.method} ${server}`);
    if (init?.method === 'DELETE') await held.get(server);
    return new Response('{}', { status: unreachable.has(server) ? 503 : 200 });
  }
  return new Response(null, { status: 404 });
};

let onToken: (token: { value: string }) => void = () => undefined;

// Capacitor's own plugin proxies over an in-memory native bridge.
const methods = (rtype: string, ...names: string[]) => names.map((name) => ({ name, rtype }));
const bridge = {
  PluginHeaders: [
    { name: 'SecureStorage', methods: methods('promise', 'internalGetItem', 'internalSetItem', 'internalRemoveItem') },
    {
      name: 'PushNotifications',
      methods: [...methods('promise', 'checkPermissions', 'requestPermissions', 'register', 'removeListener'), ...methods('callback', 'addListener')],
    },
  ],
  nativePromise: async (_plugin: string, method: string, options?: { prefixedKey: string; data?: string }) => {
    activity += 1;
    if (method === 'checkPermissions' || method === 'requestPermissions') return { receive: permission };
    if (method === 'register') return onToken({ value: 'device-token' });
    if (method === 'internalGetItem') return { data: secrets.get(options?.prefixedKey ?? '') ?? null };
    if (method === 'internalSetItem') return void secrets.set(options?.prefixedKey ?? '', options?.data ?? '');
    if (method === 'internalRemoveItem') return { success: secrets.delete(options?.prefixedKey ?? '') };
  },
  nativeCallback: async (_plugin: string, _method: string, options: { eventName: string }, listener: typeof onToken) => {
    activity += 1;
    if (options.eventName === 'registration') onToken = listener;
    return options.eventName;
  },
};

Object.assign(dom, { Capacitor: { getPlatform: () => 'ios', isNativePlatform: () => true } });
const replaced = {
  Capacitor: bridge, window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Event: dom.Event, CustomEvent: dom.CustomEvent, fetch: answer, IS_REACT_ACT_ENVIRONMENT: true,
};
for (const [name, value] of Object.entries(replaced)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const { useNativePushRegistration } = await import('./useNativePushRegistration');
const { upsertMobileConnection } = await import('./mobileConnections');
const { resetPushSignOffPendingForTests } = await import('./mobilePushTokens');
const { invalidateSettingsCache, syncDesktopSettings } = await import('@/lib/persistence');
const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { useUIStore } = await import('@/stores/useUIStore');
const { accountActions } = await import('@/stores/useOpenChamberAccountStore');
// Loaded here so that the hook's own import cannot outlast `settle` on a busy machine.
await import('@capacitor/push-notifications');

let accountRemovals = 0;
/** The account calls stay open until these resolve. */
let accountRemoval = Promise.resolve();
let accountRegistration = Promise.resolve();
accountActions.unregisterPush = async () => { accountRemovals += 1; await accountRemoval; };
accountActions.registerPush = async () => { await accountRegistration; };
accountActions.deviceIds = async () => [];

// Until the network and the native bridge have both been quiet for a while.
const settle = () => act(async () => {
  for (let quiet = 0, seen = activity; quiet < 50; quiet += 1) {
    if (seen !== activity) [seen, quiet] = [activity, 0];
    await new Promise((resolve) => setImmediate(resolve));
  }
});

let root: Root | null = null;
const Phone = () => {
  useNativePushRegistration({ enabled: true });
  return null;
};
const startApp = async () => {
  root = createRoot(document.createElement('div'));
  await act(async () => root?.render(<Phone />));
  await settle();
};
const closeApp = async () => {
  await act(async () => root?.unmount());
  root = null;
  // The next start has only what storage holds.
  resetPushSignOffPendingForTests();
};
const open = (server: string) => act(async () => {
  switchRuntimeEndpoint({ apiBaseUrl: `https://${server}.example`, clientToken: `token-${server}`, runtimeKey: `server:${server}` });
});
const loadSettings = async () => {
  await act(async () => {
    invalidateSettingsCache();
    await syncDesktopSettings({ bootstrap: false });
  });
  await settle();
};
const connect = async (server: string) => {
  await open(server);
  await loadSettings();
};
const turnOffByHand = async () => {
  await act(async () => useUIStore.getState().setNativeNotificationsEnabled(false));
  await settle();
};
const turnOnByHand = async () => {
  await act(async () => useUIStore.getState().setNativeNotificationsEnabled(true));
  await settle();
};
const sent = () => [...pushCalls].sort();
const gate = () => {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { opened, open };
};
const hasStoredToken = () => [...secrets.keys()].some((key) => key.endsWith('native-push-token'));

/** A phone that already registered with both servers, now closed. */
const registeredPhone = async () => {
  switches.a = true;
  await startApp();
  await connect('a');
  expect(sent()).toContain('POST a');
  expect(sent()).toContain('POST b');
  await closeApp();
  pushCalls = [];
  accountRemovals = 0;
};

beforeEach(async () => {
  window.localStorage.clear();
  window.localStorage.setItem('openchamber.accountApiUrl', 'https://accounts.openchamber.dev');
  secrets.clear();
  unreachable.clear();
  held.clear();
  permission = 'granted';
  accountRemoval = Promise.resolve();
  accountRegistration = Promise.resolve();
  delete switches.a;
  delete switches.b;
  useUIStore.setState({ nativeNotificationsEnabled: false });
  for (const server of ['a', 'b']) {
    await upsertMobileConnection({
      label: server, serverId: server, clientToken: `token-${server}`, candidates: [{ kind: 'direct', url: `https://${server}.example` }],
    });
  }
  pushCalls = [];
  accountRemovals = 0;
});

afterEach(async () => {
  await closeApp();
  await act(async () => {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
  });
});

afterAll(async () => {
  await dom.happyDOM.close();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

describe('phone push and the notification switch of the open server', () => {
  test('turned off by hand, it leaves every saved server and the account', async () => {
    switches.a = true;
    await startApp();
    await connect('a');
    pushCalls = [];
    await turnOffByHand();
    expect(sent()).toEqual(['DELETE a', 'DELETE b']);
    expect(accountRemovals).toBe(1);
    expect(hasStoredToken()).toBe(false);
  });

  for (const lastShown of [false, true]) {
    test(`started on a server that has it off, it leaves only that one (switch last shown: ${lastShown})`, async () => {
      await registeredPhone();
      useUIStore.setState({ nativeNotificationsEnabled: lastShown });
      switches.a = false;
      await startApp();
      await connect('a');
      expect(pushCalls.filter((call) => call.startsWith('DELETE'))).toEqual(['DELETE a']);
      expect(pushCalls.filter((call) => call.endsWith(' a')).at(-1)).toBe('DELETE a');
      expect(accountRemovals).toBe(0);
      expect(hasStoredToken()).toBe(true);
    });
  }

  test('switched from a server with it on to one with it off, it leaves only the new one', async () => {
    switches.a = true;
    switches.b = false;
    await startApp();
    await connect('a');
    pushCalls = [];
    await connect('b');
    expect(pushCalls.filter((call) => call.startsWith('DELETE'))).toEqual(['DELETE b']);
    expect(pushCalls.filter((call) => call.endsWith(' b')).at(-1)).toBe('DELETE b');
    expect(accountRemovals).toBe(0);
    expect(hasStoredToken()).toBe(true);
  });

  test('changed from elsewhere to off, it leaves only that server', async () => {
    switches.a = true;
    await startApp();
    await connect('a');
    pushCalls = [];
    switches.a = false;
    await loadSettings();
    expect(sent()).toEqual(['DELETE a']);
    expect(accountRemovals).toBe(0);
  });

  test('a value that is not loaded signs off nowhere', async () => {
    await registeredPhone();
    useUIStore.setState({ nativeNotificationsEnabled: false });
    await startApp();
    await open('b');
    await settle();
    expect(pushCalls).toEqual([]);
    await loadSettings();
    expect(pushCalls).toEqual([]);
    expect(accountRemovals).toBe(0);
  });

  test('after leaving one off server, a server with it on registers with all again', async () => {
    await registeredPhone();
    switches.a = false;
    switches.b = true;
    await startApp();
    await connect('a');
    pushCalls = [];
    await connect('b');
    expect(sent()).toContain('POST a');
    expect(sent()).toContain('POST b');
    expect(sent().filter((call) => call.startsWith('DELETE'))).toEqual([]);
  });

  for (const setting of [false, undefined]) {
    test(`a removal by hand that missed a server is tried on all of them at the next start (server sends: ${setting})`, async () => {
      switches.a = true;
      await startApp();
      await connect('a');
      unreachable.add('b');
      await turnOffByHand();
      await closeApp();
      unreachable.clear();
      pushCalls = [];
      accountRemovals = 0;
      switches.a = setting;
      await startApp();
      await loadSettings();
      expect(sent()).toEqual(['DELETE a', 'DELETE b']);
      expect(accountRemovals).toBe(1);
      expect(hasStoredToken()).toBe(false);
    });
  }

  test('a removal by hand still under way does not run again after a later registration', async () => {
    await upsertMobileConnection({
      label: 'c', serverId: 'c', clientToken: 'token-c', candidates: [{ kind: 'direct', url: 'https://c.example' }],
    });
    switches.a = true;
    await startApp();
    await connect('a');
    const c = gate();
    held.set('c', c.opened);
    unreachable.add('c');
    pushCalls = [];
    await turnOffByHand();
    expect(pushCalls).toContain('DELETE c');
    // The save comes back while the removal waits for c; only then is a server with it on opened.
    switches.a = false;
    await loadSettings();
    switches.b = true;
    await connect('b');
    expect(pushCalls).not.toContain('POST b');
    pushCalls = [];
    await act(async () => c.open());
    await settle();
    expect(pushCalls.filter((call) => call.startsWith('DELETE'))).toEqual([]);
    expect(pushCalls.filter((call) => call.endsWith(' b')).at(-1)).toBe('POST b');
  });

  test('a retry is done in its own place: nothing of it runs after a registration that was already waiting', async () => {
    await upsertMobileConnection({
      label: 'c', serverId: 'c', clientToken: 'token-c', candidates: [{ kind: 'direct', url: 'https://c.example' }],
    });
    switches.a = true;
    await startApp();
    await connect('a');
    const c = gate();
    held.set('c', c.opened);
    unreachable.add('c');
    await turnOffByHand();
    switches.a = false;
    await loadSettings();
    const registration = gate();
    accountRegistration = registration.opened;
    switches.b = true;
    await connect('b');
    // The retry has its turn here, with the switch on.
    await act(async () => c.open());
    await settle();
    await connect('a');
    pushCalls = [];
    await act(async () => registration.open());
    await settle();
    // One pass: that of the sync which just brought the switch off.
    expect(pushCalls.filter((call) => call === 'DELETE c')).toHaveLength(1);
  });

  test('turned on again by hand without permission to alert, a server with it off is the only one left', async () => {
    switches.a = true;
    switches.b = false;
    await startApp();
    await connect('a');
    unreachable.add('b');
    await turnOffByHand();
    unreachable.clear();
    permission = 'denied';
    await turnOnByHand();
    pushCalls = [];
    accountRemovals = 0;
    await connect('b');
    expect(pushCalls).toEqual(['DELETE b']);
    expect(accountRemovals).toBe(0);
  });

  test('off and on again while a registration waits at the account, a server with it off signs off only itself', async () => {
    await registeredPhone();
    switches.a = true;
    switches.b = false;
    const registration = gate();
    accountRegistration = registration.opened;
    await startApp();
    await connect('a');
    await turnOffByHand();
    await turnOnByHand();
    await connect('b');
    expect(pushCalls).toEqual([]);
    await act(async () => registration.open());
    await settle();
    expect(pushCalls).toEqual(['DELETE b']);
    expect(accountRemovals).toBe(0);
  });

  test('turned off by hand while storage refuses the mark, it still leaves every saved server and the account', async () => {
    switches.a = true;
    await startApp();
    await connect('a');
    const storage = window.localStorage;
    const refusing = {
      getItem: (key: string) => storage.getItem(key),
      removeItem: (key: string) => storage.removeItem(key),
      setItem: (key: string, value: string) => {
        if (key === 'openchamber.pushSignOffPending') throw new Error('storage full');
        storage.setItem(key, value);
      },
    };
    Object.defineProperty(window, 'localStorage', { configurable: true, value: refusing });
    try {
      expect(() => window.localStorage.setItem('openchamber.pushSignOffPending', '1')).toThrow();
      pushCalls = [];
      await turnOffByHand();
    } finally {
      Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
    }
    expect(sent()).toEqual(['DELETE a', 'DELETE b']);
    expect(accountRemovals).toBe(1);
    expect(hasStoredToken()).toBe(false);
  });

  test('turned on again while the removal waits at the account, no other saved server is signed off', async () => {
    switches.a = true;
    switches.b = false;
    await startApp();
    await connect('a');
    const removal = gate();
    accountRemoval = removal.opened;
    await turnOffByHand();
    await turnOnByHand();
    await connect('b');
    pushCalls = [];
    await act(async () => removal.open());
    await settle();
    expect(pushCalls).toEqual(['DELETE b']);
  });

  test('stopped right after the tap, with a registration under way, the next start signs off all servers', async () => {
    await registeredPhone();
    switches.a = true;
    const registration = gate();
    accountRegistration = registration.opened;
    await startApp();
    await connect('a');
    // Never answered: the app is stopped while the removal waits here.
    accountRemoval = gate().opened;
    await turnOffByHand();
    expect(window.localStorage.getItem('openchamber.pushSignOffPending')).toBe('1');
    await act(async () => registration.open());
    await settle();
    expect(pushCalls).toEqual([]);
    await closeApp();
    accountRemoval = Promise.resolve();
    switches.a = false;
    await startApp();
    await loadSettings();
    expect(sent()).toEqual(['DELETE a', 'DELETE b']);
    expect(hasStoredToken()).toBe(false);
  });

  test('in a browser, a tap off and on sends nothing and leaves no mark', async () => {
    const shell = Object.getOwnPropertyDescriptor(dom, 'Capacitor');
    Reflect.deleteProperty(dom, 'Capacitor');
    try {
      switches.a = true;
      await startApp();
      await connect('a');
      await turnOffByHand();
      expect(window.localStorage.getItem('openchamber.pushSignOffPending')).toBeNull();
      await turnOnByHand();
      expect(window.localStorage.getItem('openchamber.pushSignOffPending')).toBeNull();
      expect(pushCalls).toEqual([]);
    } finally {
      if (shell) Object.defineProperty(dom, 'Capacitor', shell);
    }
  });

  test('turned off by hand on one server after the other, no registration is left', async () => {
    switches.a = true;
    switches.b = true;
    await startApp();
    await connect('a');
    await turnOffByHand();
    await connect('b');
    pushCalls = [];
    await turnOffByHand();
    expect(sent()).toEqual(['DELETE a', 'DELETE b']);
    expect(hasStoredToken()).toBe(false);
  });
});
