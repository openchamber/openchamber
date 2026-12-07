import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import { createKeysApi, type AccountKeysRuntime, type AccountMembers } from '@openchamber/account-core';

import { writeFileAtomic } from '../opencode/atomic-write.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';

export const BROWSER_DEVICES_FILE = 'account-browser-devices.json';
export const BROWSER_LIVENESS_TTL_MS = 3 * 60_000;

const recordSchema = z.object({
  deviceId: z.string().min(1).max(80),
  token: z.string().startsWith('oc_app_'),
  apiUrl: z.string().min(1),
  encPub: z.string().min(1),
  signPub: z.string().min(1),
});

const fileSchema = z.object({ version: z.literal(1), accounts: z.record(z.string(), z.record(z.string(), recordSchema)) });

export type BrowserDeviceRecord = z.infer<typeof recordSchema>;
type BrowserDeviceFile = z.infer<typeof fileSchema>;

export type BrowserMembership =
  | { status: 'member' | 'revoked' | 'absent' | 'other_key'; members: AccountMembers }
  | { status: 'unavailable'; reason: 'needs_setup' | 'not_ready' | 'unknown' };

type Keys = Pick<AccountKeysRuntime, 'members' | 'status'>;

const without = <Value>(entries: Record<string, Value>, key: string) =>
  Object.fromEntries(Object.entries(entries).filter(([entry]) => entry !== key));

const EMPTY: BrowserDeviceFile = { version: 1, accounts: {} };
const UNKNOWN_STATES = new Set(['checking', 'offline']);

export const createBrowserDevices = ({ dataDir, keys, now = Date.now, fetchImpl = fetchWithOutboundProxy }: {
  dataDir: string;
  keys: Keys;
  now?: () => number;
  fetchImpl?: typeof fetch;
}) => {
  const filePath = path.join(dataDir, BROWSER_DEVICES_FILE);
  const verdicts = new Map<string, { live: boolean; at: number }>();
  const checks = new Map<string, Promise<boolean>>();
  const settled = new Map<string, { revision: number; live: ReadonlySet<string> }>();

  const read = (): BrowserDeviceFile => {
    try {
      const parsed = fileSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
      return parsed.success ? parsed.data : EMPTY;
    } catch {
      return EMPTY;
    }
  };

  const write = (file: BrowserDeviceFile) => {
    fs.mkdirSync(dataDir, { recursive: true });
    writeFileAtomic(filePath, `${JSON.stringify(file, null, 2)}\n`, { privateFile: true });
  };

  const update = (change: (accounts: BrowserDeviceFile['accounts']) => BrowserDeviceFile['accounts']) => {
    write({ version: 1, accounts: change(read().accounts) });
  };

  const membership = async (accountId: string, deviceId: string, signPub: string | null, fresh: boolean): Promise<BrowserMembership> => {
    const members = await keys.members(accountId, fresh);
    if (!members) {
      const state = keys.status().find((entry) => entry.accountId === accountId)?.keys;
      if (state === 'needs-setup') return { status: 'unavailable', reason: 'needs_setup' };
      return { status: 'unavailable', reason: state && UNKNOWN_STATES.has(state) ? 'unknown' : 'not_ready' };
    }
    const device = members.devices.find((entry) => entry.id === deviceId);
    if (!device) return { status: 'absent', members };
    if (device.revoked) return { status: 'revoked', members };
    if (signPub !== null && device.signPub !== signPub) return { status: 'other_key', members };
    return { status: 'member', members };
  };

  const verdictKey = (accountId: string, deviceId: string) => `${accountId}\n${deviceId}`;

  const check = async (accountId: string, deviceId: string): Promise<boolean> => {
    const key = verdictKey(accountId, deviceId);
    const result = await membership(accountId, deviceId, null, true);
    if (result.status === 'unavailable' && result.reason === 'unknown') return verdicts.get(key)?.live ?? false;
    const live = result.status === 'member';
    if (result.status === 'revoked') {
      const records = read().accounts[accountId] ?? {};
      const kept = Object.fromEntries(Object.entries(records).filter(([, record]) => record.deviceId !== deviceId));
      if (Object.keys(kept).length !== Object.keys(records).length) update((accounts) => ({ ...accounts, [accountId]: kept }));
    }
    verdicts.set(key, { live, at: now() });
    return live;
  };

  const isLive = (accountId: string, deviceId: string): Promise<boolean> => {
    const key = verdictKey(accountId, deviceId);
    const cached = verdicts.get(key);
    if (cached && now() - cached.at < BROWSER_LIVENESS_TTL_MS) return Promise.resolve(cached.live);
    const running = checks.get(key);
    if (running) return running;
    const started = check(accountId, deviceId).finally(() => checks.delete(key));
    checks.set(key, started);
    return started;
  };

  return {
    find(accountId: string, apiUrl: string, keyIds: string[]): (BrowserDeviceRecord & { keyId: string }) | null {
      const records = read().accounts[accountId] ?? {};
      for (const keyId of keyIds) {
        const record = records[keyId];
        if (record && record.apiUrl === apiUrl) return { ...record, keyId };
      }
      return null;
    },
    save(accountId: string, keyId: string, record: BrowserDeviceRecord) {
      update((accounts) => ({ ...accounts, [accountId]: { ...accounts[accountId], [keyId]: record } }));
    },
    drop(accountId: string, keyId: string) {
      update((accounts) => ({ ...accounts, [accountId]: without(accounts[accountId] ?? {}, keyId) }));
    },
    forget(accountId: string) {
      for (const key of [...verdicts.keys()]) if (key.startsWith(`${accountId}\n`)) verdicts.delete(key);
      if (!read().accounts[accountId]) return;
      update((accounts) => without(accounts, accountId));
    },
    membership,
    keysApi: (record: Pick<BrowserDeviceRecord, 'apiUrl' | 'token'>) =>
      createKeysApi({ baseUrl: record.apiUrl, token: async () => record.token, fetchImpl }),
    revision: (accountId: string) => settled.get(accountId)?.revision ?? 0,
    vouch(accountId: string, deviceId: string, since: number): boolean {
      const latest = settled.get(accountId);
      if (latest && latest.revision !== since && !latest.live.has(deviceId)) return false;
      verdicts.set(verdictKey(accountId, deviceId), { live: true, at: now() });
      return true;
    },
    isLive,
    settle(accountId: string, liveDeviceIds: ReadonlySet<string>) {
      settled.set(accountId, { revision: (settled.get(accountId)?.revision ?? 0) + 1, live: liveDeviceIds });
      const prefix = verdictKey(accountId, '');
      for (const [key, verdict] of verdicts) {
        if (key.startsWith(prefix) && verdict.live && !liveDeviceIds.has(key.slice(prefix.length))) verdicts.set(key, { live: false, at: now() });
      }
    },
    wasLive(accountId: string, deviceId: string): boolean {
      const cached = verdicts.get(verdictKey(accountId, deviceId));
      if (!cached || now() - cached.at >= BROWSER_LIVENESS_TTL_MS) void isLive(accountId, deviceId).catch(() => false);
      return cached?.live ?? false;
    },
  };
};

export type BrowserDevices = ReturnType<typeof createBrowserDevices>;
