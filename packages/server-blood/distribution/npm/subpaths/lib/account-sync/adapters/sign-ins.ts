import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { listLinearOAuthAccounts } from '../../linear/auth.js';
import { listOpenCodeOAuthAccounts } from '../../opencode/auth.js';
import { getClaudeCliAuthStatus } from '../../opencode/claude-cli-auth.js';
import { writeFileDurable } from '../state-store.js';
import { adapterOptions, checkedChange, listedRecord, recordItem, watchFiles } from './records.js';
import { createLock, readOptionalFile, revisionOf } from './support.js';
import type { ApplyResult } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createSignInsAdapter as Create, SignInsAdapter } from '../../../../contracts/lib/account-sync/adapters/sign-ins.js';

const controls = ['github', 'gitlab', 'gitea', 'forgejo'];
const account = z.string().min(1).max(512);
const login = z.strictObject({
  provider: z.enum(['github', 'gitlab', 'gitea', 'forgejo', 'linear', 'chatgpt', 'openai', 'xai', 'opencode', 'claude-code']),
  account, label: account, instance: z.string().max(512).nullable(), method: z.string().min(1).max(128).optional(),
});
const cacheSchema = z.record(z.string(), login);
type Login = z.infer<typeof login>;
const identity = (entry: Login) => logicalKey(entry.provider, entry.account);
const keyOf = (entry: Login, device: string) => logicalKey(entry.provider, entry.account, device);
const suggest = binding<(rows: [string, Login][], present: Set<string>, complete: Set<string>, parse: typeof logicalKeyComponents,
  device: string, controls: string[], id: typeof identity, key: typeof logicalKey) =>
  Awaited<ReturnType<SignInsAdapter['missing']>>>('account.signInSuggestions');
const unavailable = 'Synced sign-ins are unavailable';
const others = 'other-devices';

export const createSignInsAdapter: typeof Create = ({ dataDir, home, deviceId, incarnation, github, sourceControl, watchCredentials }) => {
  const file = path.join(dataDir, 'account-sync', `sign-ins-${revisionOf(logicalKey(incarnation, deviceId))}.json`);
  const linear = path.join(dataDir, 'linear-auth.json');
  const claude = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const lock = createLock();
  const sources = [
    { providers: ['github'], read: github.listOAuthAccounts },
    { providers: controls, read: async () => (await sourceControl.listOAuthAccounts()).filter(row => controls.includes(row.provider)) },
    { providers: ['linear'], read: () => listLinearOAuthAccounts(linear) },
    { providers: ['chatgpt', 'openai', 'xai', 'opencode'], read: listOpenCodeOAuthAccounts },
    { providers: ['claude-code'], read() {
      const state = getClaudeCliAuthStatus();
      if (state.connected) return [{ provider: 'claude-code', account: state.account ?? 'claude-code', label: state.account ?? 'Claude Agent', instance: null }];
      if (state.reason === 'logged-out' || state.reason === 'not-installed') return [];
      throw new Error('Claude login could not be read');
    } },
  ];
  async function local(filter?: string) {
    const active = sources.filter(source => !filter || source.providers.includes(filter));
    const rows = await Promise.all(active.map(async ({ providers, read }) => {
      try { return { providers, complete: true, entries: login.array().parse(await read()) }; }
      catch { return { providers, complete: false, entries: [] }; }
    }));
    const scopes = Array.from(new Set(rows.flatMap(row => row.providers)), provider => ({
      id: logicalKey(deviceId, provider), complete: rows.every(row => row.complete || !row.providers.includes(provider)),
    }));
    return { scopes, entries: new Map(rows.flatMap(row => row.entries.map(entry => [keyOf(entry, deviceId), entry] as const))) };
  }
  async function cached(): Promise<Record<string, Login>> {
    const bytes = await readOptionalFile(file);
    if (!bytes) return {};
    try { return cacheSchema.parse(JSON.parse(Buffer.from(bytes).toString())); }
    catch { throw new Error(unavailable); }
  }
  function scopeOf(key: string) {
    const [provider, , device] = logicalKeyComponents(key);
    return device === deviceId && provider ? logicalKey(device, provider) : others;
  }
  return {
    ...adapterOptions('sign-ins'), scopeOf,
    async list() {
      const { scopes, entries } = await local();
      const additional = Object.entries(await cached().catch((): Record<string, Login> => ({})));
      return { scopes: [...scopes, { id: others, complete: false }],
        items: [...entries, ...additional].map(([key, value]) => listedRecord(key, scopeOf(key), value)) };
    },
    async read(key) {
      const entry = scopeOf(key) === others ? (await cached())[key] : (await local(logicalKeyComponents(key)[0])).entries.get(key);
      if (!entry) throw new Error('Sign-in is no longer available');
      return recordItem(entry);
    },
    apply: ops => lock(async () => {
      const cache = await cached().catch(() => null);
      if (!cache) return ops.map(({ key }): ApplyResult => ({ key, result: 'deferred', reason: unavailable }));
      let dirty = false;
      const results = ops.map((op): ApplyResult => {
        const [provider, id, device, extra] = logicalKeyComponents(op.key);
        if (!provider || !id || !device || !/^[A-Za-z0-9_-]{16,64}$/.test(device) || device === deviceId || extra !== undefined) {
          return { key: op.key, result: 'rejected', reason: 'Sign-in belongs to an invalid or local device' };
        }
        const current = Object.hasOwn(cache, op.key) ? cache[op.key] ?? null : null;
        const { result, next } = checkedChange(op, current, login.refine(entry => keyOf(entry, device) === op.key));
        if (next !== undefined) {
          if (next) cache[op.key] = next;
          else delete cache[op.key];
          dirty = true;
        }
        return result;
      });
      if (dirty) await writeFileDurable(file, JSON.stringify(cache));
      return results;
    }),
    watch(mark) {
      const stop = watchFiles([path.join(dataDir, 'github-auth.json'), path.join(dataDir, 'source-control-auth.json'), linear,
        path.join(claude, '.credentials.json'), path.join(home, '.claude.json')], mark);
      const off = watchCredentials(mark);
      return () => { stop(); off(); };
    },
    async missing() {
      const { entries, scopes } = await local();
      const present = new Set(Array.from(entries.values(), identity));
      const complete = new Set(scopes.filter(row => row.complete).map(row => row.id));
      return suggest(Object.entries(await cached()), present, complete, logicalKeyComponents, deviceId, controls, identity, logicalKey);
    },
  };
};
