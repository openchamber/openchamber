import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { createKeysApi, type AccountMembers, type AccountKeysRuntime } from '@openchamber/account-core';
import { binding } from '../../native.js';
import { writeFileAtomic } from '../opencode/atomic-write.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import type { BrowserMembership } from '../../../contracts/lib/openchamber-account/browser-devices.js';

export const BROWSER_DEVICES_FILE = 'account-browser-devices.json';
export const BROWSER_LIVENESS_TTL_MS = 180000;

const device = z.object({
  deviceId: z.string().min(1).max(80),
  token: z.string().startsWith('oc_app_'),
  apiUrl: z.string().min(1),
  encPub: z.string().min(1),
  signPub: z.string().min(1),
});
const file = z.object({ version: z.literal(1), accounts: z.record(z.string(), z.record(z.string(), device)) });
type Device = z.infer<typeof device>;
type Accounts = z.infer<typeof file>['accounts'];
type Verdict = { live: boolean; at: number };
type Settlement = { revision: number; live: ReadonlySet<string> };
const classify = binding<(members: AccountMembers | null, id: string, key: string | null, state?: string) =>
  BrowserMembership>('core.membership');
const accepts = binding<(latest: Settlement | undefined, id: string, since: number) => boolean>('core.vouch');
const verdict = binding<(result: BrowserMembership) => boolean | undefined>('core.verdict');
const fresh = binding<(entry: Verdict | undefined, clock: () => number) => boolean>('core.fresh');

export function createBrowserDevices({ dataDir, keys, now = Date.now, fetchImpl = fetchWithOutboundProxy }: {
  dataDir: string; keys: Pick<AccountKeysRuntime, 'members' | 'status'>; now?: () => number; fetchImpl?: typeof fetch;
}) {
  const path = join(dataDir, BROWSER_DEVICES_FILE);
  const cache = new Map<string, Verdict>();
  const running = new Map<string, Promise<boolean>>();
  const snapshots = new Map<string, Settlement>();
  const revision = (id: string) => snapshots.get(id)?.revision ?? 0;
  const key = (account: string, id: string) => `${account}\n${id}`;
  function read(): Accounts {
    try { return file.parse(JSON.parse(readFileSync(path, 'utf8'))).accounts; }
    catch { return {}; }
  }
  function write(accounts: Accounts) {
    mkdirSync(dataDir, { recursive: true });
    writeFileAtomic(path, JSON.stringify({ version: 1, accounts }, null, 2) + '\n', { privateFile: true });
  }
  async function membership(account: string, id: string, publicKey: string | null, refresh: boolean) {
    const members = await keys.members(account, refresh);
    return classify(members, id, publicKey, members ? undefined : keys.status().find(row => row.accountId === account)?.keys);
  }
  async function check(account: string, id: string, index: string) {
    const result = await membership(account, id, null, true);
    const live = verdict(result);
    if (live === undefined) return cache.get(index)?.live ?? false;
    if (result.status === 'revoked') {
      const accounts = read();
      const records = accounts[account] ?? {};
      const remaining = Object.entries(records).filter(([, entry]) => entry.deviceId !== id);
      if (remaining.length !== Object.keys(records).length) write({ ...accounts, [account]: Object.fromEntries(remaining) });
    }
    cache.set(index, { live, at: now() });
    return live;
  }
  function isLive(account: string, id: string) {
    const index = key(account, id);
    const entry = cache.get(index);
    if (entry && fresh(entry, now)) return Promise.resolve(entry.live);
    const previous = running.get(index);
    if (previous) return previous;
    const request = check(account, id, index).finally(() => running.delete(index));
    running.set(index, request);
    return request;
  }
  return {
    membership, isLive, revision,
    find(account: string, apiUrl: string, ids: string[]) {
      const records = read()[account] ?? {};
      for (const keyId of ids) {
        const entry = records[keyId];
        if (entry && entry.apiUrl === apiUrl) return { ...entry, keyId };
      }
      return null;
    },
    save(account: string, id: string, record: Device) {
      const accounts = read();
      write({ ...accounts, [account]: { ...accounts[account], [id]: record } });
    },
    drop(account: string, id: string) {
      const accounts = read();
      const records = { ...accounts[account] };
      delete records[id];
      write({ ...accounts, [account]: records });
    },
    forget(account: string) {
      for (const index of cache.keys()) if (index.startsWith(key(account, ''))) cache.delete(index);
      const accounts = read();
      if (!accounts[account]) return;
      delete accounts[account];
      write(accounts);
    },
    keysApi: (record: Pick<Device, 'apiUrl' | 'token'>) =>
      createKeysApi({ baseUrl: record.apiUrl, fetchImpl, token: async () => record.token }),
    vouch(account: string, id: string, since: number) {
      if (!accepts(snapshots.get(account), id, since)) return false;
      cache.set(key(account, id), { live: true, at: now() });
      return true;
    },
    settle(account: string, live: ReadonlySet<string>) {
      snapshots.set(account, { revision: revision(account) + 1, live });
      const prefix = key(account, '');
      for (const [index, entry] of cache) {
        if (index.startsWith(prefix) && entry.live && !live.has(index.slice(prefix.length))) {
          cache.set(index, { live: false, at: now() });
        }
      }
    },
    wasLive(account: string, id: string) {
      const entry = cache.get(key(account, id));
      if (!fresh(entry, now)) void isLive(account, id).catch(() => false);
      return entry?.live ?? false;
    },
  };
}
