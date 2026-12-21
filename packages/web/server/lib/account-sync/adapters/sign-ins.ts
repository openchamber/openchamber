import path from 'node:path';

import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import type { createGitHubAuthStore } from '../../github/auth.js';
import { listLinearOAuthAccounts } from '../../linear/auth.js';
import { listOpenCodeOAuthAccounts } from '../../opencode/auth.js';
import { getClaudeCliAuthStatus } from '../../opencode/claude-cli-auth.js';
import type { createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import type { ApplyOp, ApplyResult, DirtyHint, Listing, SyncAdapter } from '../contracts.js';
import { writeFileDurable } from '../state-store.js';
import { adapterOptions, checkedChange, listedRecord, recordItem, watchFiles } from './records.js';
import { createLock, readOptionalFile, revisionOf } from './support.js';

const sourceControlProviders = ['github', 'gitlab', 'gitea', 'forgejo'];
const codeProviders = ['chatgpt', 'openai', 'xai', 'opencode'];
const signInSchema = z.strictObject({
  provider: z.enum(['github', 'gitlab', 'gitea', 'forgejo', 'linear', 'chatgpt', 'openai', 'xai', 'opencode', 'claude-code']),
  account: z.string().min(1).max(512),
  label: z.string().min(1).max(512),
  instance: z.string().max(512).nullable(),
  method: z.string().min(1).max(128).optional(),
});
const devicePattern = /^[A-Za-z0-9_-]{16,64}$/;
const cacheSchema = z.record(z.string(), signInSchema);
type SignIn = z.output<typeof signInSchema>;
type SignInSource = { providers: string[]; list: () => Promise<unknown[]> };

const accountKey = ({ provider, account }: SignIn) => logicalKey(provider, account);
const deviceKey = ({ provider, account }: SignIn, deviceId: string) => logicalKey(provider, account, deviceId);
const routeFor = (login: SignIn) => {
  if (sourceControlProviders.includes(login.provider)) return { type: 'source-control', provider: login.provider, instance: login.instance } as const;
  if (login.provider === 'linear') return { type: 'linear' } as const;
  if (login.provider === 'claude-code') return { type: 'claude-cli' } as const;
  return { type: 'opencode', integrationId: login.provider, methodId: login.method } as const;
};

type SignInSuggestion = SignIn & { devices: string[]; action: ReturnType<typeof routeFor> };
export type SignInsAdapter = SyncAdapter & { missing: () => Promise<SignInSuggestion[]> };

export const createSignInsAdapter = ({ dataDir, home, deviceId, incarnation, github, sourceControl, watchCredentials }: {
  dataDir: string; home: string; deviceId: string; incarnation: string;
  github: ReturnType<typeof createGitHubAuthStore>; sourceControl: ReturnType<typeof createSourceControlAuthStore>;
  watchCredentials: (markDirty: (hint?: DirtyHint) => void) => () => void;
}): SignInsAdapter => {
  const cacheFile = path.join(dataDir, 'account-sync', `sign-ins-${revisionOf(logicalKey(incarnation, deviceId))}.json`);
  const linearFile = path.join(dataDir, 'linear-auth.json');
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const lock = createLock();
  const sources: SignInSource[] = [
    { providers: ['github'], list: github.listOAuthAccounts },
    { providers: sourceControlProviders, list: async () => (await sourceControl.listOAuthAccounts()).filter(({ provider }) => sourceControlProviders.includes(provider)) },
    { providers: ['linear'], list: async () => listLinearOAuthAccounts(linearFile) },
    { providers: codeProviders, list: listOpenCodeOAuthAccounts },
    { providers: ['claude-code'], list: async () => {
      const { connected, reason, account } = getClaudeCliAuthStatus();
      if (!connected && reason !== 'logged-out' && reason !== 'not-installed') throw new Error('Claude login could not be read');
      return connected ? [{ provider: 'claude-code', account: account ?? 'claude-code', label: account ?? 'Claude Agent', instance: null }] : [];
    } },
  ];
  const readLocal = async (provider?: string) => {
    const active = provider ? sources.filter(({ providers }) => providers.includes(provider)) : sources;
    const results = await Promise.all(active.map(async ({ providers, list }) => {
      try {
        return { providers, complete: true, entries: z.array(signInSchema).parse(await list()) };
      } catch {
        return { providers, complete: false, entries: [] };
      }
    }));
    return {
      scopes: [...new Set(results.flatMap(({ providers }) => providers))].map((provider) => ({
        id: logicalKey(deviceId, provider), complete: results.every((result) => !result.providers.includes(provider) || result.complete),
      })),
      entries: new Map(results.flatMap(({ entries }) => entries.map((entry) => [deviceKey(entry, deviceId), entry] as const))),
    };
  };
  const readCache = async () => {
    const data = await readOptionalFile(cacheFile);
    if (!data) return {};
    try {
      return cacheSchema.parse(JSON.parse(Buffer.from(data).toString('utf8')));
    } catch {
      throw new Error('Synced sign-ins are unavailable');
    }
  };
  const scopeOf = (key: string) => {
    const [provider, , device] = logicalKeyComponents(key);
    return device === deviceId && provider ? logicalKey(device, provider) : 'other-devices';
  };
  const apply = (ops: ApplyOp[]) => lock(async () => {
    const cache = await readCache().catch(() => null);
    if (!cache) return ops.map((op): ApplyResult => ({
      key: op.key, result: 'deferred', reason: 'Synced sign-ins are unavailable',
    }));
    const results: ApplyResult[] = [];
    let updated = false;
    for (const op of ops) {
      const [provider, account, device, extra] = logicalKeyComponents(op.key);
      if (!provider || !account || !device || !devicePattern.test(device) || device === deviceId || extra !== undefined) {
        results.push({ key: op.key, result: 'rejected', reason: 'Sign-in belongs to an invalid or local device' });
        continue;
      }
      const current = Object.hasOwn(cache, op.key) ? cache[op.key] ?? null : null;
      const { result, next } = checkedChange(op, current, signInSchema.refine((value) => deviceKey(value, device) === op.key));
      results.push(result);
      if (next === undefined) continue;
      if (next) cache[op.key] = next;
      else delete cache[op.key];
      updated = true;
    }
    if (updated) await writeFileDurable(cacheFile, JSON.stringify(cache));
    return results;
  });
  return {
    ...adapterOptions('sign-ins'),
    scopeOf,
    async list(): Promise<Listing> {
      const local = await readLocal();
      const cached = Object.entries(await readCache().catch(() => ({})));
      return {
        scopes: [...local.scopes, { id: 'other-devices', complete: false }],
        items: [...local.entries, ...cached].map(([key, value]) => listedRecord(key, scopeOf(key), value)),
      };
    },
    async read(key) {
      const entry = scopeOf(key) === 'other-devices' ? (await readCache())[key] : (await readLocal(logicalKeyComponents(key)[0])).entries.get(key);
      if (!entry) throw new Error('Sign-in is no longer available');
      return recordItem(entry);
    },
    apply,
    watch(markDirty) {
      const stopFiles = watchFiles([
        path.join(dataDir, 'github-auth.json'), path.join(dataDir, 'source-control-auth.json'), linearFile,
        path.join(claudeDir, '.credentials.json'), path.join(home, '.claude.json'),
      ], markDirty);
      const stopCredentials = watchCredentials(markDirty);
      return () => { stopFiles(); stopCredentials(); };
    },
    async missing() {
      const local = await readLocal();
      const present = new Set([...local.entries.values()].map(accountKey));
      const logins = new Map<string, SignIn & { devices: string[] }>();
      for (const [key, entry] of Object.entries(await readCache())) {
        const device = logicalKeyComponents(key)[2];
        const id = accountKey(entry);
        if (!device || device === deviceId || present.has(id) || !local.scopes.some(({ id: scope, complete }) =>
          complete && scope === logicalKey(deviceId, entry.provider))) continue;
        const login = logins.get(id) ?? { ...entry, devices: [] };
        login.devices.push(device);
        logins.set(id, login);
      }
      return [...logins.values()].map((login) => ({ ...login, action: routeFor(login) }));
    },
  };
};
