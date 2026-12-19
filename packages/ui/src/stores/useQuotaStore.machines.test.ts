import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { ProviderResult } from '@/types';
import { quotaScopeOf, useQuotaStore } from './useQuotaStore';

const MACHINE = 'a1b2c3d4e5f6';
const OTHER = '0f0f0f0f0f0f';

const result = (usedPercent: number, fetchedAt = 123): ProviderResult => ({
  providerId: 'claude', providerName: 'Claude', ok: true, configured: true, fetchedAt, accountLabel: `account-${usedPercent}`,
  usage: { windows: { session: {
    usedPercent, remainingPercent: 100 - usedPercent, windowSeconds: 18000,
    resetAfterSeconds: 100, resetAt: 1000, resetAtFormatted: null, resetAfterFormatted: null,
  } } },
});
const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); };
const deferred = () => {
  let complete: ((response: Response) => void) | undefined;
  const promise = new Promise<Response>(resolve => { complete = resolve; });
  return { promise, complete: (response: Response) => complete?.(response) };
};

/** The machine a request names, from the directory header the runtime adds; null for this computer. */
const machineOf = (init?: RequestInit) => {
  const directory = decodeURIComponent(new Headers(init?.headers).get('x-opencode-directory') ?? '');
  return /^\/nodes\/([0-9a-f]{12})@settings$/.exec(directory)?.[1] ?? null;
};

let handle: (url: string, machine: string | null) => Promise<Response>;
const network = spyOn(globalThis, 'fetch');

beforeEach(() => {
  useQuotaStore.getState().resetForRuntimeSwitch();
  network.mockImplementation((input, init) => handle(input.toString(), machineOf(init)));
});
afterEach(() => {
  useQuotaStore.getState().resetForRuntimeSwitch();
  network.mockReset();
});
afterAll(() => network.mockRestore());

const scope = (machine: string | null) => quotaScopeOf(useQuotaStore.getState(), machine);

describe('usage is kept per machine', () => {
  test('each machine shows its own figures and account, and this computer keeps its own', async () => {
    handle = async (_url, machine) => Response.json(result(machine === MACHINE ? 80 : 10));
    await useQuotaStore.getState().fetchProviderQuota('claude');
    await useQuotaStore.getState().fetchProviderQuota('claude', false, MACHINE);
    expect(scope(null).results[0].usage?.windows.session.usedPercent).toBe(10);
    expect(scope(MACHINE).results[0].usage?.windows.session.usedPercent).toBe(80);
    expect(scope(MACHINE).results[0].accountLabel).toBe('account-80');
    expect(scope(OTHER).results).toEqual([]);
  });

  test('a failed refresh keeps the last figures but takes the latest verdict on the login, with its own source', async () => {
    const expired = { ...result(0), ok: false, usage: null, error: 'Claude session expired.', loginExpired: 'opencode' };
    const answers = [{ ...result(30), accountSource: 'claude-code' }, expired, { ...expired, loginExpired: undefined, error: 'Request timed out' }];
    handle = async () => Response.json(answers.shift());
    await useQuotaStore.getState().fetchProviderQuota('claude');
    await useQuotaStore.getState().fetchProviderQuota('claude');
    expect(scope(null).results[0]).toMatchObject({ loginExpired: 'opencode', accountSource: 'claude-code', usage: { windows: { session: { usedPercent: 30 } } } });
    await useQuotaStore.getState().fetchProviderQuota('claude');
    expect(scope(null).results[0].loginExpired).toBeUndefined();
    expect(scope(null).results[0].usage?.windows.session.usedPercent).toBe(30);
  });

  test('the same provider on two machines is two requests, and one machine\'s failure stays with it', async () => {
    const onMachine = deferred();
    handle = (_url, machine) => (machine === MACHINE ? onMachine.promise : Promise.resolve(Response.json(result(10))));
    const pending = useQuotaStore.getState().fetchProviderQuota('claude', false, MACHINE);
    await useQuotaStore.getState().fetchProviderQuota('claude');
    expect(network.mock.calls).toHaveLength(2);
    expect(scope(MACHINE).isLoading).toBe(true);
    expect(scope(null).isLoading).toBe(false);
    onMachine.complete(Response.json({ error: 'The machine cannot be reached right now.', code: 'node_unreachable' }, { status: 503 }));
    expect(await pending).toBe(false);
    expect(scope(MACHINE).refreshErrors.claude).toBe('The machine cannot be reached right now.');
    expect(scope(null).refreshErrors).toEqual({});
    expect(scope(null).results).toHaveLength(1);
  });

  test('a machine that stops answering is marked with the reason and keeps only its own last figures', async () => {
    handle = async (url, machine) => (url.includes('/api/quota/providers') ? Response.json({ providers: ['claude'] }) : Response.json(result(machine ? 80 : 10)));
    await useQuotaStore.getState().fetchQuotas(['claude'], { machine: MACHINE });
    await useQuotaStore.getState().fetchQuotas(['claude']);
    const before = scope(MACHINE).results;

    for (const [status, code, reason] of [[503, 'node_unreachable', 'offline'], [409, 'needs_update', 'outdated'], [403, 'host_only_route', 'forbidden']] as const) {
      handle = async (_url, machine) => (machine ? Response.json({ error: 'no', code }, { status }) : Response.json(result(10)));
      expect(await useQuotaStore.getState().fetchQuotas(['claude'], { machine: MACHINE })).toBe(false);
      expect(scope(MACHINE).unavailable).toBe(reason);
      expect(scope(MACHINE).results).toBe(before);
      expect(scope(MACHINE).isLoading).toBe(false);
    }
    expect(scope(null).unavailable).toBeNull();
    expect(scope(null).results[0].usage?.windows.session.usedPercent).toBe(10);

    handle = async (url) => (url.includes('/api/quota/providers') ? Response.json({ providers: ['claude'] }) : Response.json(result(55)));
    expect(await useQuotaStore.getState().fetchQuotas(['claude'], { machine: MACHINE })).toBe(true);
    expect(scope(MACHINE).unavailable).toBeNull();
    expect(scope(MACHINE).results[0].usage?.windows.session.usedPercent).toBe(55);
  });

  test('an answer that arrives after a runtime switch is dropped, for every machine', async () => {
    const late = deferred();
    handle = () => late.promise;
    const pending = useQuotaStore.getState().fetchProviderQuota('claude', false, MACHINE);
    await settle();
    useQuotaStore.getState().resetForRuntimeSwitch();
    late.complete(Response.json(result(80)));
    expect(await pending).toBe(false);
    await settle();
    expect(useQuotaStore.getState().scopes).toEqual({});
  });

  test('extension providers of one machine do not appear on another', async () => {
    handle = async (_url, machine) => Response.json({ extensions: machine === MACHINE ? [{ id: 'ext-teapot', name: 'Teapot', icon: 'cup', guestId: 'teapot', providers: [] }] : [] });
    await useQuotaStore.getState().loadExtensionProviders(MACHINE);
    await useQuotaStore.getState().loadExtensionProviders();
    expect(scope(MACHINE).extensionProviders.map((entry) => entry.id)).toEqual(['ext-teapot']);
    expect(scope(null).extensionProviders).toEqual([]);
  });
});
