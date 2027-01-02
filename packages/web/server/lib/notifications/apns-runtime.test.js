import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApnsRuntime } from './apns-runtime.js';
import { openPushContent } from './push-seal.js';
import { accountPushTag } from './account-push-delivery.js';
import { sessionKeyFor } from './session-key.js';
import { deriveServerId } from '../relay/signing-key.js';

// A real P-256 key so the ES256 signing path (direct mode) runs for real.
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const P8 = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const APNS_CONFIG = { keyId: 'KEY123', teamId: 'TEAM123', p8: P8, bundleId: 'com.openchamber.app', environment: 'sandbox' };

// In-memory fs so add-then-read reflects within a test.
const createMemoryFs = () => {
  let content = null;
  return {
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async () => {
      if (content == null) {
        const err = new Error('ENOENT');
        err.code = 'ENOENT';
        throw err;
      }
      return content;
    }),
    writeFile: vi.fn(async (_path, data) => {
      content = data;
    }),
  };
};

// In-memory relay key store: the auto-generated signing keypair persists and
// reads back; `generations` counts how many keypairs were minted.
const makeMemoryKeyStore = () => {
  const slots = {};
  const store = {
    generations: 0,
    getOrCreate: async (slot, generate) => {
      if (!slots[slot]) {
        store.generations += 1;
        slots[slot] = await generate();
      }
      return slots[slot];
    },
    generation: () => 0,
  };
  return store;
};

const makeDeps = (overrides = {}) => {
  const settings = {};
  return {
    fsPromises: createMemoryFs(),
    path: { dirname: () => '/tmp' },
    crypto,
    http2: { connect: vi.fn(() => { throw new Error('http2 must not be used in relay mode'); }) },
    APNS_TOKENS_FILE_PATH: '/tmp/apns-tokens.json',
    readSettingsFromDiskMigrated: vi.fn(async () => settings),
    relayKeyStore: makeMemoryKeyStore(),
    ...overrides,
  };
};

const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

// Mirror of the relay's verifier (crypto.subtle), to prove the server's signatures are valid.
const verifyRelaySignature = async (publicKeyJwk, message, sigB64Url) => {
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: publicKeyJwk.kty, crv: publicKeyJwk.crv, x: publicKeyJwk.x, y: publicKeyJwk.y },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new Uint8Array(Buffer.from(sigB64Url, 'base64url')),
    new TextEncoder().encode(message),
  );
};

const isRegister = ([url]) => String(url).endsWith('/register-token');
const isSend = ([url]) => String(url) === 'https://relay.test/v1/push/send';

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENCHAMBER_PUSH_RELAY_URL;
  delete process.env.OPENCHAMBER_PUSH_RELAY_DISABLED;
  delete process.env.OPENCHAMBER_APNS_ENVIRONMENT;
});

describe('apns runtime relay mode (default)', () => {
  it('counts a relay send as delivered only when some device result is ok', async () => {
    let results = [{ token: 'tokenA', ok: false, drop: false }];
    vi.stubGlobal('fetch', vi.fn(async (url) => (isRegister([url]) ? jsonResponse({ ok: true }) : jsonResponse({ results }))));
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenA');

    expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b', tag: 'x' }, {})).toBe(false);
    results = [];
    expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b', tag: 'x' }, {})).toBe(false);
    results = [{ token: 'tokenA', ok: true, drop: false }];
    expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b', tag: 'x' }, {})).toBe(true);
  });

  it('removing a token takes it from every session, unbinds it on the relay once, and never sends a token it did not hold', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const isUnregister = ([url]) => String(url) === 'https://relay.test/v1/push/unregister-token';

    const deps = makeDeps();
    const runtime = createApnsRuntime(deps);
    await runtime.addOrUpdateApnsToken('s1', 'tokenA');
    await runtime.addOrUpdateApnsToken('s2', 'tokenA');
    await runtime.addOrUpdateApnsToken('s2', 'tokenB');

    await runtime.removeApnsToken('s1', 'tokenNeverHeld');
    expect(fetchMock.mock.calls.filter(isUnregister)).toHaveLength(0);

    const storedTokens = () => Object.values(JSON.parse(deps.fsPromises.writeFile.mock.calls.at(-1)[1]).tokensBySession)
      .flat().map((entry) => entry.deviceToken);

    // A new sign-in that never signed this phone up still signs it off.
    await runtime.removeApnsToken('s3', 'tokenA');
    expect(storedTokens()).toEqual(['tokenB']);
    expect(fetchMock.mock.calls.filter(isUnregister)).toHaveLength(1);

    // A repeat from a sign-in that did hold it changes nothing.
    await runtime.removeApnsToken('s1', 'tokenA');
    expect(storedTokens()).toEqual(['tokenB']);
    const unregisterCalls = fetchMock.mock.calls.filter(isUnregister);
    expect(unregisterCalls).toHaveLength(1);
    const body = JSON.parse(unregisterCalls[0][1].body);
    expect(body.token).toBe('tokenA');
    expect(await verifyRelaySignature(body.publicKeyJwk, `unregister.${body.ts}.tokenA`, body.sig)).toBe(true);
  });

  it('registers tokens (signed) and posts signed generic text, dropping dead tokens', async () => {
    const fetchMock = vi.fn(async (url) =>
      isRegister([url])
        ? jsonResponse({ ok: true })
        : jsonResponse({
            results: [
              { token: 'tokenA', ok: true, drop: false },
              { token: 'tokenDead', ok: false, drop: true },
            ],
          }),
    );
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';

    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenA');
    await runtime.addOrUpdateApnsToken('s2', 'tokenDead');

    // Each new token is bound on the relay with a signed register-token call.
    const registerCalls = fetchMock.mock.calls.filter(isRegister);
    expect(registerCalls).toHaveLength(2);
    for (const [url, init] of registerCalls) {
      expect(url).toBe('https://relay.test/v1/push/register-token');
      const body = JSON.parse(init.body);
      expect(body.publicKeyJwk).toMatchObject({ kty: 'EC', crv: 'P-256' });
      expect(typeof body.ts).toBe('number');
      expect(body.platform).toBe('ios');
      expect(await verifyRelaySignature(body.publicKeyJwk, `${body.ts}.${body.token}.${body.platform}`, body.sig)).toBe(true);
    }

    fetchMock.mockClear();
    await runtime.sendApnsToAllUiSessions(
      { title: 'Agent response is ready', body: 'My session', badge: 3, tag: 'ready-x', data: { sessionId: 'sess1' } },
      {},
    );

    const sendCall = fetchMock.mock.calls.find(isSend);
    expect(sendCall).toBeTruthy();
    const sent = JSON.parse(sendCall[1].body);
    expect(sendCall[1].headers.authorization).toBeUndefined();
    expect(new Set(sent.tokens)).toEqual(new Set(['tokenA', 'tokenDead']));
    expect(sent.title).toBe('Agent response is ready');
    expect(sent.body).toBe('My session');
    expect(sent.badge).toBe(3);
    expect(sent.env).toBe('production');
    expect(sent.data).toMatchObject({ sessionId: 'sess1' });
    expect(sent.data.serverId).toBe(deriveServerId({ crypto }, sent.publicKeyJwk));
    expect(sent.publicKeyJwk).toMatchObject({ kty: 'EC', crv: 'P-256' });
    const sendMessage = `${sent.ts}.${[...sent.tokens].sort().join(',')}.${sent.title}`;
    expect(await verifyRelaySignature(sent.publicKeyJwk, sendMessage, sent.sig)).toBe(true);

    // tokenDead should have been dropped → next send targets only tokenA.
    fetchMock.mockClear();
    await runtime.sendApnsToAllUiSessions({ title: 'x', body: 'y', tag: 't' }, {});
    expect(JSON.parse(fetchMock.mock.calls.find(isSend)[1].body).tokens).toEqual(['tokenA']);
  });

  it('reuses one persisted keypair (same serverId) across register + send', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';

    const deps = makeDeps();
    const runtime = createApnsRuntime(deps);
    await runtime.addOrUpdateApnsToken('s1', 'tokenA');
    await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b', tag: 'x' }, {});

    const keys = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).publicKeyJwk);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(keys.every((k) => k.x === keys[0].x && k.y === keys[0].y)).toBe(true);
    // Keypair was generated + persisted exactly once.
    expect(deps.relayKeyStore.generations).toBe(1);
  });

  it('honors an explicit sandbox environment override for every token', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    process.env.OPENCHAMBER_APNS_ENVIRONMENT = 'sandbox';

    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenA', undefined, 'ios', 'production');
    await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });

    const sent = JSON.parse(fetchMock.mock.calls.find(isSend)[1].body);
    expect(sent.env).toBe('sandbox');
  });

  it('routes each token to its registered environment (dev build sandbox, release production)', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';

    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenXcode', undefined, 'ios', 'sandbox');
    await runtime.addOrUpdateApnsToken('s2', 'tokenStore', undefined, 'ios', 'production');
    await runtime.addOrUpdateApnsToken('s3', 'tokenLegacy'); // no environment → production

    fetchMock.mockClear();
    await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });

    const sends = fetchMock.mock.calls.filter(isSend).map(([, init]) => JSON.parse(init.body));
    expect(sends).toHaveLength(2);
    const byEnv = Object.fromEntries(sends.map((s) => [s.env, new Set(s.tokens)]));
    expect(byEnv.sandbox).toEqual(new Set(['tokenXcode']));
    expect(byEnv.production).toEqual(new Set(['tokenStore', 'tokenLegacy']));
  });

  it('seals the text for a device that gave a key, and only for that device', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const pushKey = crypto.randomBytes(32).toString('base64');

    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenSealed', undefined, 'ios', 'production', pushKey);
    await runtime.addOrUpdateApnsToken('s2', 'tokenPlain', undefined, 'ios', 'production');

    fetchMock.mockClear();
    await runtime.sendApnsToAllUiSessions({ title: 'Agent response is ready', body: 'Fix the login bug', data: { sessionId: 'ses_1' } });

    const sends = fetchMock.mock.calls.filter(isSend).map(([, init]) => JSON.parse(init.body));
    const sealed = sends.find((send) => send.tokens.includes('tokenSealed'));
    const plain = sends.find((send) => send.tokens.includes('tokenPlain'));
    // The relay sees no session name for the sealed device...
    expect(sealed.tokens).toEqual(['tokenSealed']);
    expect(sealed.body).toBe('');
    expect(JSON.stringify(sealed)).not.toContain('Fix the login bug');
    expect(sealed.data.sessionId).toBe('ses_1');
    // ...and the phone opens it with its key.
    expect(openPushContent(pushKey, sealed.data.enc)).toEqual({ title: 'Agent response is ready', body: 'Fix the login bug' });
    // An app without a key keeps getting the text as before.
    expect(plain.body).toBe('Fix the login bug');
    expect(plain.data.enc).toBeUndefined();
  });

  it('seals the richer phone text when one is given, and sends it nowhere else', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const pushKey = crypto.randomBytes(32).toString('base64');

    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenSealed', undefined, 'ios', 'production', pushKey);
    await runtime.addOrUpdateApnsToken('s2', 'tokenPlain', undefined, 'ios', 'production');

    fetchMock.mockClear();
    await runtime.sendApnsToAllUiSessions({
      title: 'Agent response is ready',
      body: 'Fix the login bug',
      sealed: { title: 'Fix the login bug', body: 'Done, the redirect loop is gone' },
      data: { sessionId: 'ses_1' },
    });

    const sends = fetchMock.mock.calls.filter(isSend).map(([, init]) => JSON.parse(init.body));
    const sealed = sends.find((send) => send.tokens.includes('tokenSealed'));
    const plain = sends.find((send) => send.tokens.includes('tokenPlain'));
    expect(openPushContent(pushKey, sealed.data.enc)).toEqual({ title: 'Fix the login bug', body: 'Done, the redirect loop is gone' });
    expect(JSON.stringify(sends)).not.toContain('redirect loop');
    expect(plain).toMatchObject({ title: 'Agent response is ready', body: 'Fix the login bug' });
  });

  it('seals the link a tap follows with the text, and the relay never sees it', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const pushKey = crypto.randomBytes(32).toString('base64');
    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenSealed', undefined, 'ios', 'production', pushKey);
    await runtime.addOrUpdateApnsToken('s2', 'tokenPlain', undefined, 'ios', 'production');
    fetchMock.mockClear();
    const url = 'openchamber://tracker-item?url=https%3A%2F%2Fgithub.com%2Facme%2Fsecret%2Fpull%2F7';
    await runtime.sendApnsToAllUiSessions({ title: 'Pull request update', body: '', sealed: { title: 'Merged', body: 'acme/secret#7', url } });
    const sends = fetchMock.mock.calls.filter(isSend).map(([, init]) => JSON.parse(init.body));
    const sealed = sends.find((send) => send.tokens.includes('tokenSealed'));
    expect(openPushContent(pushKey, sealed.data.enc)).toEqual({ title: 'Merged', body: 'acme/secret#7', url });
    expect(JSON.stringify(sends)).not.toContain('secret');
  });

  describe('when the relay cannot be reached', () => {
    const refused = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    const timedOut = () => new DOMException('The operation was aborted due to timeout', 'TimeoutError');

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('limits every relay request in time', async () => {
      const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
      vi.stubGlobal('fetch', fetchMock);
      const runtime = createApnsRuntime(makeDeps());
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });

      expect(fetchMock.mock.calls).toHaveLength(2);
      for (const [, init] of fetchMock.mock.calls) expect(init.signal).toBeInstanceOf(AbortSignal);
    });

    it('sends once more after a short delay when the request never left', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      const fetchMock = vi.fn()
        .mockRejectedValueOnce(refused())
        .mockResolvedValueOnce(jsonResponse({ results: [] }));
      vi.stubGlobal('fetch', fetchMock);
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.useFakeTimers({ toFake: ['setTimeout'] });

      const sending = runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });
      await vi.advanceTimersByTimeAsync(4_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await sending;

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body);
    });

    it('does not retry a push past its deadline, and retries one whose deadline leaves room', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

      const tight = vi.fn().mockRejectedValueOnce(refused()).mockResolvedValueOnce(jsonResponse({ results: [{ token: 'tokenA', ok: true }] }));
      vi.stubGlobal('fetch', tight);
      const late = runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' }, { deadlineAt: Date.now() + 3_000 });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await late).toBe(false);
      expect(tight).toHaveBeenCalledTimes(1);

      const roomy = vi.fn().mockRejectedValueOnce(refused()).mockResolvedValueOnce(jsonResponse({ results: [{ token: 'tokenA', ok: true }] }));
      vi.stubGlobal('fetch', roomy);
      const inTime = runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' }, { deadlineAt: Date.now() + 20_000 });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await inTime).toBe(true);
      expect(roomy).toHaveBeenCalledTimes(2);
    });

    it('gives an attempt near the deadline only the time left, and a send without one the full 15 s', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
      const timeouts = vi.spyOn(AbortSignal, 'timeout');

      vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(refused()).mockResolvedValueOnce(jsonResponse({ results: [{ token: 'tokenA', ok: true }] })));
      const sending = runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' }, { deadlineAt: Date.now() + 7_000 });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await sending).toBe(true);
      expect(timeouts.mock.calls.map(([ms]) => ms)).toEqual([7_000, 2_000]);

      timeouts.mockClear();
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ results: [{ token: 'tokenA', ok: true }] })));
      expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' })).toBe(true);
      expect(timeouts.mock.calls.map(([ms]) => ms)).toEqual([15_000]);
    });

    it('floors a fractional time left to whole milliseconds, and skips the attempt when none is left', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
      const timeouts = vi.spyOn(AbortSignal, 'timeout');
      const fetchMock = vi.fn(async () => jsonResponse({ results: [{ token: 'tokenA', ok: true }] }));
      vi.stubGlobal('fetch', fetchMock);

      expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' }, { deadlineAt: Date.now() + 2_500.7 })).toBe(true);
      expect(timeouts.mock.calls.map(([ms]) => ms)).toEqual([2_500]);

      timeouts.mockClear();
      fetchMock.mockClear();
      expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' }, { deadlineAt: Date.now() + 0.4 })).toBe(false);
      expect(fetchMock.mock.calls.filter(isSend)).toHaveLength(0);
      expect(timeouts).not.toHaveBeenCalled();
    });

    it('does not send again when the relay may have the request', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      for (const error of [timedOut(), Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })]) {
        const fetchMock = vi.fn().mockRejectedValue(error);
        vi.stubGlobal('fetch', fetchMock);
        await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
      }
      expect(warn.mock.calls.map((call) => call.join(' '))).toEqual([
        '[APNs relay] request failed: no answer in 15 s, not retried',
        '[APNs relay] request failed: fetch failed (ECONNRESET)',
      ]);
    });

    it('logs once more and gives up when the retry fails too', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      const fetchMock = vi.fn().mockRejectedValue(refused());
      vi.stubGlobal('fetch', fetchMock);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.useFakeTimers({ toFake: ['setTimeout'] });

      const sending = runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });
      await vi.advanceTimersByTimeAsync(5_000);
      await sending;

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls.map((call) => call.join(' '))).toEqual([
        '[APNs relay] unreachable (ECONNREFUSED), retrying in 5 s',
        '[APNs relay] request failed: fetch failed (ECONNREFUSED)',
      ]);
    });

    it('keeps an unchecked failure message and its includes receiver', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      await runtime.addOrUpdateApnsToken('s1', 'tokenA');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const message = {
        includes: vi.fn(function (code) {
          expect(this).toBe(message);
          expect(code).toBe(7);
          return 'present';
        }),
      };
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue({ message, code: 7 }));
      await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });
      expect(message.includes).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith('[APNs relay] request failed:', message);
    });

    it('sends to other devices while one send waits for its retry', async () => {
      const runtime = createApnsRuntime(makeDeps());
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
      // Each device with a push key is its own send, in registration order.
      await runtime.addOrUpdateApnsToken('s1', 'tokenRefused', undefined, 'ios', 'production', crypto.randomBytes(32).toString('base64'));
      await runtime.addOrUpdateApnsToken('s2', 'tokenOther', undefined, 'android', 'production', crypto.randomBytes(32).toString('base64'));
      const fetchMock = vi.fn(async (_url, init) => {
        if (JSON.parse(init.body).tokens.includes('tokenRefused')) throw refused();
        return jsonResponse({ results: [] });
      });
      vi.stubGlobal('fetch', fetchMock);
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.useFakeTimers({ toFake: ['setTimeout'] });

      const sending = runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });
      await vi.advanceTimersByTimeAsync(0);
      const sentTo = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).tokens[0]);
      expect(new Set(sentTo)).toEqual(new Set(['tokenRefused', 'tokenOther']));
      await vi.advanceTimersByTimeAsync(5_000);
      await sending;
    });
  });

  it('no-ops (no relay call) when no tokens are registered', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const runtime = createApnsRuntime(makeDeps());
    await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('apns runtime direct fallback (relay disabled)', () => {
  it('leaves direct APNs environment unset without an explicit override (per-token routing)', async () => {
    const { environment: _environment, ...configWithoutEnvironment } = APNS_CONFIG;
    const runtime = createApnsRuntime(
      makeDeps({ readSettingsFromDiskMigrated: vi.fn(async () => ({ apnsConfig: configWithoutEnvironment })) }),
    );

    await expect(runtime.resolveApnsConfig()).resolves.toMatchObject({ environment: null });
  });

  it('sends each token to the APNs host of its registered environment', async () => {
    process.env.OPENCHAMBER_PUSH_RELAY_DISABLED = 'true';
    const { environment: _environment, ...configWithoutEnvironment } = APNS_CONFIG;
    const hosts = [];
    const http2 = {
      connect: (host) => {
        const targeted = [];
        hosts.push({ host, targeted });
        return {
          on: () => {},
          close: () => {},
          request: (headers) => {
            targeted.push(String(headers[':path']).replace('/3/device/', ''));
            const listeners = {};
            const req = {
              on: (event, cb) => { listeners[event] = cb; return req; },
              setEncoding: () => req,
              end: () => {
                queueMicrotask(() => {
                  listeners.response?.({ ':status': '200' });
                  listeners.end?.();
                });
              },
            };
            return req;
          },
        };
      },
    };
    const runtime = createApnsRuntime(
      makeDeps({ http2, readSettingsFromDiskMigrated: vi.fn(async () => ({ apnsConfig: configWithoutEnvironment })) }),
    );
    await runtime.addOrUpdateApnsToken('s1', 'tokenXcode', undefined, 'ios', 'sandbox');
    await runtime.addOrUpdateApnsToken('s2', 'tokenStore', undefined, 'ios', 'production');
    await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b', tag: 'ready-x' });

    const byHost = Object.fromEntries(hosts.map(({ host, targeted }) => [host, targeted]));
    expect(byHost['https://api.sandbox.push.apple.com']).toEqual(['tokenXcode']);
    expect(byHost['https://api.push.apple.com']).toEqual(['tokenStore']);
  });

  it('signApnsJwt produces a 3-part ES256 token with the expected header/claims', () => {
    const runtime = createApnsRuntime(makeDeps());
    const parts = runtime.signApnsJwt(APNS_CONFIG).split('.');
    expect(parts).toHaveLength(3);
    expect(JSON.parse(Buffer.from(parts[0], 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY123' });
    expect(JSON.parse(Buffer.from(parts[1], 'base64url').toString()).iss).toBe('TEAM123');
  });
});

describe('apns token persistence', () => {
  it('saves the next token after a write fails on a full disk', async () => {
    process.env.OPENCHAMBER_PUSH_RELAY_DISABLED = 'true';
    const fsPromises = createMemoryFs();
    fsPromises.writeFile.mockImplementationOnce(async () => {
      const error = new Error('ENOSPC: no space left on device, write');
      error.code = 'ENOSPC';
      throw error;
    });
    const runtime = createApnsRuntime(makeDeps({ fsPromises }));

    await expect(runtime.addOrUpdateApnsToken('s1', 'tokenA')).rejects.toThrow('ENOSPC');
    await expect(runtime.addOrUpdateApnsToken('s1', 'tokenB')).resolves.toBeUndefined();

    const stored = JSON.parse(await fsPromises.readFile());
    expect(Object.values(stored.tokensBySession).flat().map((entry) => entry.deviceToken)).toEqual(['tokenB']);
  });
});

describe('clearing handled notifications from the phones', () => {
  const isClear = ([url]) => String(url) === 'https://relay.test/v1/push/clear';

  it('asks the relay to clear the tags on every device, sealed or not, signed over the tags', async () => {
    const fetchMock = vi.fn(async (url) =>
      isRegister([url]) ? jsonResponse({ ok: true }) : jsonResponse({ results: [{ token: 'tokenGone', ok: false, drop: true }] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenPlain');
    await runtime.addOrUpdateApnsToken('s2', 'tokenSealed', undefined, 'android', undefined, crypto.randomBytes(32).toString('base64'));
    await runtime.addOrUpdateApnsToken('s3', 'tokenGone');

    fetchMock.mockClear();
    await runtime.clearApnsNotifications({ tags: ['ready-ses_1', 'question-ses_1'], badge: 2 });

    const clearCalls = fetchMock.mock.calls.filter(isClear);
    expect(clearCalls).toHaveLength(1);
    const sent = JSON.parse(clearCalls[0][1].body);
    expect(new Set(sent.tokens)).toEqual(new Set(['tokenPlain', 'tokenSealed', 'tokenGone']));
    expect(sent).toMatchObject({ tags: ['ready-ses_1', 'question-ses_1'], badge: 2, env: 'production' });
    expect(sent.title).toBeUndefined();
    const message = `${sent.ts}.${[...sent.tokens].sort().join(',')}.clear.${sent.tags.join(',')}`;
    expect(await verifyRelaySignature(sent.publicKeyJwk, message, sent.sig)).toBe(true);

    // A token the relay reports dead is dropped, as on a send.
    fetchMock.mockClear();
    await runtime.clearApnsNotifications({ tags: ['ready-ses_2'] });
    expect(new Set(JSON.parse(fetchMock.mock.calls.find(isClear)[1].body).tokens)).toEqual(new Set(['tokenPlain', 'tokenSealed']));
  });

  it('says once that a relay without the route cannot clear, and sends nothing visible instead', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn(async (url) => (isRegister([url]) ? jsonResponse({ ok: true }) : new Response('not found', { status: 404 })));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenA');

    await runtime.clearApnsNotifications({ tags: ['ready-ses_1'] });
    await runtime.clearApnsNotifications({ tags: ['ready-ses_2'] });

    expect(fetchMock.mock.calls.filter(isSend)).toHaveLength(0);
    expect(warn.mock.calls.filter(([line]) => String(line).includes('cannot clear'))).toHaveLength(1);
    warn.mockRestore();
  });

  it('clears more tags than the relay accepts per request', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const runtime = createApnsRuntime(makeDeps());
    await runtime.addOrUpdateApnsToken('s1', 'tokenA');
    const tags = Array.from({ length: 21 }, (_, index) => `question-ses_${index}@${index + 1}`);

    await runtime.clearApnsNotifications({ tags, badge: 1 });

    const requests = fetchMock.mock.calls.filter(isClear).map(([, init]) => JSON.parse(init.body));
    expect(requests.map((request) => request.tags.length)).toEqual([20, 1]);
    expect(requests.flatMap((request) => request.tags)).toEqual(tags);
    expect(requests.map((request) => request.badge)).toEqual([1, 1]);
  });

  it('sends a background push without an alert in direct mode', async () => {
    process.env.OPENCHAMBER_PUSH_RELAY_DISABLED = 'true';
    const requests = [];
    const http2 = {
      connect: () => ({
        on: () => {},
        close: () => {},
        request: (headers) => {
          const listeners = {};
          const request = { headers, body: '' };
          requests.push(request);
          const req = {
            on: (event, cb) => { listeners[event] = cb; return req; },
            setEncoding: () => req,
            end: (body) => {
              request.body = body;
              queueMicrotask(() => {
                listeners.response?.({ ':status': '200' });
                listeners.end?.();
              });
            },
          };
          return req;
        },
      }),
    };
    const runtime = createApnsRuntime(
      makeDeps({ http2, readSettingsFromDiskMigrated: vi.fn(async () => ({ apnsConfig: APNS_CONFIG })) }),
    );
    await runtime.addOrUpdateApnsToken('s', 'tokenDirect');
    await runtime.clearApnsNotifications({ tags: ['ready-ses_1'], badge: 0 });

    expect(requests).toHaveLength(1);
    expect(requests[0].headers).toMatchObject({ 'apns-push-type': 'background', 'apns-priority': '5' });
    expect(requests[0].headers['apns-collapse-id']).toBeUndefined();
    expect(JSON.parse(requests[0].body)).toEqual({ aps: { 'content-available': 1 }, clear: 'ready-ses_1', badge: 0 });
  });
});

describe('account push', () => {
  const accountDevice = () => {
    const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const { kty, crv, x, y } = pair.publicKey.export({ format: 'jwk' });
    return { privateKey: pair.privateKey, sealPublicJwk: { kty, crv, x, y } };
  };

  const openV2 = (privateKey, sealed, aad) => {
    const combined = Buffer.from(sealed.slice(3), 'base64');
    const point = combined.subarray(0, 65);
    const ephemeral = crypto.createPublicKey({
      key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33, 65).toString('base64url') },
      format: 'jwk',
    });
    const shared = crypto.diffieHellman({ privateKey, publicKey: ephemeral });
    const key = Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.alloc(0), Buffer.from('openchamber-push-v2'), 32));
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, combined.subarray(65, 77));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(combined.subarray(combined.length - 16));
    return JSON.parse(Buffer.concat([decipher.update(combined.subarray(77, combined.length - 16)), decipher.final()]).toString('utf8'));
  };

  const deliverAll = async (notifications) => ({ results: notifications.map(({ deviceId }) => ({ deviceId, ok: true, status: 200 })), skipped: [] });

  const setup = async ({ targets, send = deliverAll }) => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const accountPush = {
      targets: vi.fn(async () => targets),
      send: vi.fn(send),
      clear: vi.fn(async () => ({ results: [], skipped: [] })),
    };
    const accountDeviceIds = { [sessionKeyFor('phone-session')]: 'dev-phone' };
    const runtime = createApnsRuntime(makeDeps({ accountPush, accountDeviceIdsBySession: async () => new Map(Object.entries(accountDeviceIds)) }));
    await runtime.addOrUpdateApnsToken('phone-session', 'tokenPhone', undefined, 'ios', 'production', crypto.randomBytes(32).toString('base64'));
    await runtime.addOrUpdateApnsToken('other-session', 'tokenOther', undefined, 'ios', 'production');
    fetchMock.mockClear();
    const relayTokens = () => fetchMock.mock.calls.filter(isSend).flatMap(([, init]) => JSON.parse(init.body).tokens);
    return { runtime, accountPush, relayTokens, fetchMock };
  };

  const push = {
    title: 'Agent response is ready',
    body: 'Fix the login bug',
    sealed: { title: 'Fix the login bug', body: 'Done', url: 'openchamber://session/ses_1' },
    tag: 'ready-ses_01JABCDEFGHJKMNPQRSTVWXYZ01',
    badge: 3,
    data: { sessionId: 'ses_1' },
  };

  it('seals for each account device and sends nothing through the relay to a phone it covers', async () => {
    const phone = accountDevice();
    const tablet = accountDevice();
    const targets = {
      instanceId: 'inst-1',
      devices: [
        { deviceId: 'dev-phone', platform: 'ios', sealPublicJwk: phone.sealPublicJwk },
        { deviceId: 'dev-tablet', platform: 'android', sealPublicJwk: tablet.sealPublicJwk },
      ],
    };
    const { runtime, accountPush, relayTokens } = await setup({ targets });

    await runtime.sendApnsToAllUiSessions(push);

    expect(accountPush.send).toHaveBeenCalledTimes(1);
    const [notifications] = accountPush.send.mock.calls[0];
    expect(notifications.map((entry) => entry.deviceId)).toEqual(['dev-phone', 'dev-tablet']);
    const collapseId = notifications[0].collapseId;
    expect(collapseId).toMatch(/^[A-Za-z0-9._:-]{1,30}$/);
    expect(notifications.every((entry) => entry.collapseId === collapseId && entry.badge === 3)).toBe(true);
    expect(JSON.stringify(notifications)).not.toContain('Fix the login bug');
    expect(openV2(phone.privateKey, notifications[0].sealed, 'inst-1.dev-phone')).toEqual({ ...push.sealed, sessionId: 'ses_1' });
    expect(openV2(tablet.privateKey, notifications[1].sealed, 'inst-1.dev-tablet')).toEqual({ ...push.sealed, sessionId: 'ses_1' });
    expect(relayTokens()).toEqual(['tokenOther']);
  });

  it('keeps the relay send for a phone whose account device is not a target', async () => {
    const targets = { instanceId: 'inst-1', devices: [{ deviceId: 'dev-elsewhere', platform: 'ios', sealPublicJwk: accountDevice().sealPublicJwk }] };
    const { runtime, accountPush, relayTokens } = await setup({ targets });

    await runtime.sendApnsToAllUiSessions(push);

    expect(accountPush.send.mock.calls[0][0].map((entry) => entry.deviceId)).toEqual(['dev-elsewhere']);
    expect(new Set(relayTokens())).toEqual(new Set(['tokenPhone', 'tokenOther']));
  });

  it('skips the relay send for a phone that named its account device when it registered, even on a password connection', async () => {
    const targets = { instanceId: 'inst-1', devices: [{ deviceId: 'dev-signed-in', platform: 'ios', sealPublicJwk: accountDevice().sealPublicJwk }] };
    const { runtime, relayTokens } = await setup({ targets });
    await runtime.addOrUpdateApnsToken('password-session', 'tokenPassword', undefined, 'ios', 'production', undefined, ['dev-signed-in']);
    await runtime.addOrUpdateApnsToken('bad-ids-session', 'tokenBadIds', undefined, 'ios', 'production', undefined, ['not an id!']);

    await runtime.sendApnsToAllUiSessions(push);

    expect(new Set(relayTokens())).toEqual(new Set(['tokenPhone', 'tokenOther', 'tokenBadIds']));
  });

  it.each([
    ['rejected by the account', async (notifications) => ({ results: notifications.map(({ deviceId }) => ({ deviceId, ok: false, status: 410, reason: 'Unregistered' })), skipped: [] })],
    ['skipped by the account', async (notifications) => ({ results: [], skipped: notifications.map(({ deviceId }) => deviceId) })],
    ['a failed request', async () => null],
    ['a thrown request', async () => { throw new Error('offline'); }],
  ])('falls back to the relay for a covered phone after %s', async (_case, send) => {
    const targets = { instanceId: 'inst-1', devices: [{ deviceId: 'dev-phone', platform: 'ios', sealPublicJwk: accountDevice().sealPublicJwk }] };
    const { runtime, accountPush, relayTokens } = await setup({ targets, send });

    await runtime.sendApnsToAllUiSessions(push);

    expect(accountPush.send).toHaveBeenCalledTimes(1);
    expect(new Set(relayTokens())).toEqual(new Set(['tokenPhone', 'tokenOther']));
  });

  it('falls back to the relay for a covered phone whose key cannot seal', async () => {
    const targets = { instanceId: 'inst-1', devices: [{ deviceId: 'dev-phone', platform: 'ios', sealPublicJwk: { kty: 'EC', crv: 'P-256', x: 'bad', y: 'bad' } }] };
    const { runtime, accountPush, relayTokens } = await setup({ targets });

    await runtime.sendApnsToAllUiSessions(push);

    expect(accountPush.send).not.toHaveBeenCalled();
    expect(new Set(relayTokens())).toEqual(new Set(['tokenPhone', 'tokenOther']));
  });

  it('sends exactly as before when the account has no targets', async () => {
    const { runtime, accountPush, relayTokens, fetchMock } = await setup({ targets: null });

    await runtime.sendApnsToAllUiSessions(push);
    await runtime.clearApnsNotifications({ tags: ['ready-ses_1@5'], badge: 0 });

    expect(accountPush.send).not.toHaveBeenCalled();
    expect(accountPush.clear).not.toHaveBeenCalled();
    expect(new Set(relayTokens())).toEqual(new Set(['tokenPhone', 'tokenOther']));
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/clear'))).toHaveLength(1);
  });

  it('clears the same mapped tags on every account device, and on the relay as before', async () => {
    const targets = { instanceId: 'inst-1', devices: [{ deviceId: 'dev-phone', platform: 'ios', sealPublicJwk: accountDevice().sealPublicJwk }] };
    const { runtime, accountPush, fetchMock } = await setup({ targets });

    await runtime.sendApnsToAllUiSessions(push);
    await runtime.clearApnsNotifications({ tags: [`${push.tag}@17`, 'question-ses_1@18'], badge: 1 });

    const sentCollapseId = accountPush.send.mock.calls[0][0][0].collapseId;
    expect(accountPush.clear).toHaveBeenCalledWith({ deviceIds: ['dev-phone'], tags: [sentCollapseId, 'question-ses_1'], badge: 1 });
    const relayClear = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/clear')).map(([, init]) => JSON.parse(init.body));
    expect(relayClear[0].tags).toEqual([`${push.tag}@17`, 'question-ses_1@18']);
  });

  it('maps a tag to the account charset and length, the same way every time', () => {
    expect(accountPushTag('question-ses_1')).toBe('question-ses_1');
    const long = accountPushTag('ready-ses_01JABCDEFGHJKMNPQRSTVWXYZ01');
    expect(long).toMatch(/^h:[A-Za-z0-9_-]{28}$/);
    expect(accountPushTag('ready-ses_01JABCDEFGHJKMNPQRSTVWXYZ01')).toBe(long);
    expect(accountPushTag('ready-ses_01JABCDEFGHJKMNPQRSTVWXYZ02')).not.toBe(long);
    expect(accountPushTag('plugin-a b')).toMatch(/^h:[A-Za-z0-9_-]{28}$/);
  });
});

describe('an APNs push the hub must send before a deadline', () => {
  it('is not posted to the relay once the deadline passed while the request was prepared', async () => {
    const fetchMock = vi.fn(async (url) => (isRegister([url]) ? jsonResponse({ ok: true }) : jsonResponse({ results: [{ token: 'tokenA', ok: true }] })));
    vi.stubGlobal('fetch', fetchMock);
    process.env.OPENCHAMBER_PUSH_RELAY_URL = 'https://relay.test/v1/push/send';
    const fsPromises = createMemoryFs();
    const runtime = createApnsRuntime(makeDeps({ fsPromises }));
    await runtime.addOrUpdateApnsToken('s1', 'tokenA');
    const clock = { now: Date.now() };
    vi.spyOn(Date, 'now').mockImplementation(() => clock.now);
    const readFile = fsPromises.readFile.getMockImplementation();
    fsPromises.readFile.mockImplementation(async (...args) => { clock.now += 5_000; return readFile(...args); });
    try {
      expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b', tag: 'x' }, { deadlineAt: clock.now + 1_000 })).toBe(false);
      expect(fetchMock.mock.calls.filter(isSend)).toHaveLength(0);
      expect(await runtime.sendApnsToAllUiSessions({ title: 't', body: 'b', tag: 'x' }, { deadlineAt: clock.now + 60_000 })).toBe(true);
      expect(fetchMock.mock.calls.filter(isSend)).toHaveLength(1);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
