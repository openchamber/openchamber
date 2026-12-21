import path from 'node:path';

import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import { parsePublicGitIdentityProfile, toPublicGitIdentityProfile, type createGitIdentityStore, type StoredGitIdentityProfile } from '../../git/identity-storage.js';
import { importStoredApiKey, readStoredApiKeys } from '../../opencode/auth.js';
import { isExtensionProviderId } from '../../source-control/provider-id.js';
import type { AuthUser, createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import type { ApplyOp, ApplyResult, Listing, SyncAdapter } from '../contracts.js';
import { adapterOptions, checkedChange, jsonObjectSchema, listedRecord, recordItem, watchFiles } from './records.js';
import type { AccountSyncServices } from './services.js';
import type { ConfigSyncStore } from './config-values.js';

const providerSchema = z.strictObject({ key: z.string().min(1) });
const envSchema = z.strictObject({ variable: z.string().optional(), secret: z.string().optional() })
  .refine(({ variable, secret }) => variable !== undefined || secret !== undefined);
const extensionSchema = z.strictObject({
  origin: z.string(), token: z.string(), scope: z.string(),
  user: z.strictObject({
    id: z.union([z.number(), z.string()]), login: z.string(), avatarUrl: z.string().optional(), name: z.string().optional(), email: z.string().optional(),
  }).transform(({ id, login, name, email, avatarUrl }) => {
    const user: AuthUser = { id, login };
    if (name !== undefined) user.name = name;
    if (email !== undefined) user.email = email;
    if (avatarUrl !== undefined) user.avatarUrl = avatarUrl;
    return user;
  }),
});

const projectScope = (identity: string) => logicalKey('env', 'project', identity);
type EnvironmentValue = { variable?: string; secret?: string };
const scopeOf = (key: string) => {
  const [kind, level, identity] = logicalKeyComponents(key);
  if (kind !== 'env') return kind ?? '';
  return level === 'project' && identity ? projectScope(identity) : 'env/user';
};
const envEntries = (entry?: { secrets?: Record<string, string> | undefined; variables?: Record<string, string> | undefined }) =>
  [...new Set([...Object.keys(entry?.secrets ?? {}), ...Object.keys(entry?.variables ?? {})])].map((name) => {
    const variable = entry?.variables && Object.hasOwn(entry.variables, name) ? entry.variables[name] : undefined;
    const secret = entry?.secrets && Object.hasOwn(entry.secrets, name) ? entry.secrets[name] : undefined;
    const value: EnvironmentValue = {};
    if (variable !== undefined) value.variable = variable;
    if (secret !== undefined) value.secret = secret;
    return [name, value] as const;
  });

type Options = Pick<AccountSyncServices, 'dataDir' | 'homeDir' | 'environmentStore' | 'projectIdentityRuntime' | 'watchCredentials'> & {
  identities: ReturnType<typeof createGitIdentityStore>;
  sourceControl: ReturnType<typeof createSourceControlAuthStore>;
  config: ConfigSyncStore;
};

type SecretsAdapter = SyncAdapter & { machineBound(): string[] };

export const createSecretsAdapter = ({
  dataDir, homeDir, environmentStore, projectIdentityRuntime, watchCredentials, identities, sourceControl, config,
}: Options): SecretsAdapter => {
  const hasProject = (identity: string) => projectIdentityRuntime.projectIdsWithIdentity(identity).length > 0;
  const paths = [
    path.join(dataDir, 'environment.json'), path.join(dataDir, 'git-identities.json'), path.join(dataDir, 'source-control-auth.json'),
    path.join(dataDir, 'project-identities.json'),
  ];
  const listEnv = () => {
    const { user, projects } = environmentStore.readSyncEntries();
    return [
      ...envEntries(user).map(([name, value]) => [logicalKey('env', 'user', name), value] as const),
      ...Object.entries(projects ?? {}).filter(([identity]) => hasProject(identity))
        .flatMap(([identity, entry]) => envEntries(entry).map(([name, value]) => [logicalKey('env', 'project', identity, name), value] as const)),
    ];
  };
  const listProviders = async () => [...(await readStoredApiKeys()).keys].map(([id, value]) => [logicalKey('provider', id), value] as const);
  const identityValue = (stored: StoredGitIdentityProfile) => {
    if (stored.sshKey) return null;
    const profile = toPublicGitIdentityProfile(stored);
    const key = profile.signingKey;
    if (!key || (!path.posix.isAbsolute(key) && !path.win32.isAbsolute(key))) return jsonObjectSchema.parse(profile);
    if (!path.isAbsolute(key)) return null;
    const relative = path.relative(homeDir, key);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
    return jsonObjectSchema.parse({ ...profile, signingKey: `~/${relative.split(path.sep).join('/')}` });
  };
  const identityMachineBound = () => identities.getProfiles().filter((profile) => identityValue(profile) === null)
    .map(({ id }) => logicalKey('git-identity', id));
  const listIdentities = () => identities.getProfiles().flatMap((profile) => {
    const value = identityValue(profile);
    return value ? [[logicalKey('git-identity', profile.id), value] as const] : [];
  });
  const listTokens = async () => (await sourceControl.listExtensionTokens()).map(({ provider, credentialId, value }) =>
    [logicalKey('extension', provider, credentialId), jsonObjectSchema.parse(value)] as const);
  const listConfig = () => config.listSecrets().entries.map(([key, value]) => [key, { value }] as const);
  const sources = [
    { list: listEnv, scopes: () => ['env/user', ...projectIdentityRuntime.identityIds().map(projectScope)] },
    { list: listIdentities, scopes: () => ['git-identity'] },
    { list: listTokens, scopes: () => ['extension'] },
  ];
  const apply = async (op: ApplyOp): Promise<ApplyResult> => {
    const parts = logicalKeyComponents(op.key);
    const [kind, id, third, fourth] = parts;
    if (kind === 'provider' && id && parts.length === 2) {
      return importStoredApiKey(id, (current) => checkedChange(op, current, providerSchema));
    }
    if (kind === 'env' && third && (id === 'user' ? parts.length === 3 : id === 'project' && fourth && parts.length === 4)) {
      const identity = id === 'project' ? third : null;
      if (identity && !hasProject(identity)) return { key: op.key, result: 'deferred', reason: 'Project is absent on this device' };
      return environmentStore.importVariable<ApplyResult>(identity, fourth ?? third, (current) =>
        identity && !hasProject(identity) ? { result: { key: op.key, result: 'deferred', reason: 'Project is absent on this device' } }
          : checkedChange(op, current, envSchema));
    }
    if (kind === 'git-identity' && id && parts.length === 2) {
      return identities.importProfile(id, (current) => {
        const value = current ? identityValue(current) : null;
        if (current && !value) return { result: { key: op.key, result: 'deferred', reason: 'Git identity has a local key path' } };
        const { result, next } = checkedChange(op, value, jsonObjectSchema);
        if (next === undefined) return { result };
        const profile = next && parsePublicGitIdentityProfile(next, id);
        const key = profile?.signingKey;
        if (key && (path.posix.isAbsolute(key) || path.win32.isAbsolute(key) || (key.startsWith('~/') && key.split(/[\\/]/).includes('..')))) {
          return { result: { key: op.key, result: 'rejected', reason: 'Invalid Git identity key path' } };
        }
        if (profile && key?.startsWith('~/')) profile.signingKey = path.join(homeDir, key.slice(2));
        return { result, next: profile };
      });
    }
    if (kind === 'extension' && isExtensionProviderId(id) && third && parts.length === 3) {
      return sourceControl.importExtensionToken(id, third, (current) => checkedChange(op, current, extensionSchema));
    }
    if (kind === 'config') return config.applySecret(op);
    return { key: op.key, result: 'rejected', reason: 'Invalid secret key' };
  };

  return {
    ...adapterOptions('secrets', true),
    scopeOf,
    machineBound: identityMachineBound,
    async list() {
      const providers = readStoredApiKeys().then(({ keys, ambiguous }): Listing => ({
        scopes: [{ id: 'provider', complete: ambiguous.length === 0 }],
        items: [...keys].map(([id, value]) => listedRecord(logicalKey('provider', id), 'provider', value)),
      })).catch((): Listing => ({ scopes: [{ id: 'provider', complete: false }], items: [] }));
      const results = await Promise.all(sources.map(async ({ list, scopes }): Promise<Listing> => {
        const ids = scopes();
        try {
          const entries = await list();
          return { scopes: ids.map((id) => ({ id, complete: id !== 'git-identity' || identityMachineBound().length === 0 })), items: entries.map(([key, value]) =>
            listedRecord(key, scopeOf(key), value)) };
        } catch {
          return { scopes: ids.map((id) => ({ id, complete: false })), items: [] };
        }
      }));
      results.push(await providers);
      try {
        const { complete, entries } = config.listSecrets();
        results.push({ scopes: [{ id: 'config', complete }], items: entries.map(([key, value]) => listedRecord(key, 'config', { value })) });
      } catch {
        results.push({ scopes: [{ id: 'config', complete: false }], items: [] });
      }
      return { scopes: results.flatMap(({ scopes }) => scopes), items: results.flatMap(({ items }) => items) };
    },
    async read(key) {
      try {
        const kind = logicalKeyComponents(key)[0];
        const source = sources.find(({ scopes }) => scopes().includes(kind === 'env' ? 'env/user' : scopeOf(key)));
        const entries = kind === 'provider' ? await listProviders() : kind === 'config' ? listConfig() : await source?.list();
        const entry = entries?.find(([candidate]) => candidate === key);
        if (entry) return recordItem(entry[1]);
      } catch {
        throw new Error('Secret store could not be read');
      }
      throw new Error('Secret is no longer available');
    },
    apply: (ops) => Promise.all(ops.map((op) => apply(op).catch((): ApplyResult =>
      ({ key: op.key, result: 'deferred', reason: 'Secret store could not apply the item' })))),
    watch(markDirty) {
      const stopEnv = environmentStore.subscribeChanges(markDirty);
      const stopIdentities = identities.subscribeChanges(markDirty);
      const stopFiles = watchFiles([...paths, path.join(homeDir, '.config', 'openchamber', 'git-identities.json')], markDirty);
      const stopConfig = config.watch(markDirty);
      const stopCredentials = watchCredentials(markDirty);
      return () => { stopEnv(); stopIdentities(); stopFiles(); stopConfig(); stopCredentials(); };
    },
  };
};
