import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { parsePublicGitIdentityProfile, toPublicGitIdentityProfile, type StoredGitIdentityProfile } from '../../git/identity-storage.js';
import { importStoredApiKey, readStoredApiKeys } from '../../opencode/auth.js';
import { isExtensionProviderId } from '../../source-control/provider-id.js';
import { adapterOptions, checkedChange, jsonObjectSchema, listedRecord, recordItem, watchFiles } from './records.js';
import type { ApplyOp, ApplyResult, Listing } from '../../../../contracts/lib/account-sync/contracts.js';
import type { AuthUser } from '../../../../contracts/lib/source-control/auth-storage.js';
import type { createSecretsAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/secrets.js';

const text = z.string();
const provider = z.strictObject({ key: text.min(1) });
const env = z.strictObject({ variable: text.optional(), secret: text.optional() })
  .refine(row => row.secret !== undefined || row.variable !== undefined);
const extension = z.strictObject({
  origin: text, token: text, scope: text,
  user: z.strictObject({ id: z.union([z.number(), text]), login: text, avatarUrl: text.optional(), name: text.optional(), email: text.optional() })
    .transform(({ id, login, name, email, avatarUrl }) => {
      const user: AuthUser = { id, login };
      if (name !== undefined) user.name = name;
      if (email !== undefined) user.email = email;
      if (avatarUrl !== undefined) user.avatarUrl = avatarUrl;
      return user;
    }),
});
type Environment = ReturnType<Parameters<typeof Create>[0]['environmentStore']['readSyncEntries']>;
const entries = binding<(group: Environment['user']) => Map<string, z.infer<typeof env>>>('account.portableEnvironment');
const kind = binding<(parts: string[], valid: typeof isExtensionProviderId) =>
  'env' | 'git-identity' | 'extension' | 'provider' | 'config' | null>('account.portableKind');
const signing = binding<(key: string, paths: typeof path, home: string, incoming: boolean, split: RegExp) => string | undefined>('account.portableSigning');
const projectScope = (id: string) => logicalKey('env', 'project', id);
function scopeOf(key: string) {
  const [type, level, id] = logicalKeyComponents(key);
  if (type !== 'env') return type ?? '';
  return level === 'project' && id ? projectScope(id) : 'env/user';
}
type Row = readonly [string, z.infer<typeof jsonObjectSchema>];
type Source = { scopes: () => string[]; list: () => Row[] | Promise<Row[]> };
const failed = (ids: string[]): Listing => ({ scopes: ids.map(id => ({ id, complete: false })), items: [] });
export const createSecretsAdapter: typeof Create = ({
  dataDir, homeDir, environmentStore, projectIdentityRuntime: projects, identities, sourceControl, config, watchCredentials,
}) => {
  const present = (id: string) => projects.projectIdsWithIdentity(id).length > 0;
  const paths = ['environment', 'git-identities', 'source-control-auth', 'project-identities'].map(file => path.join(dataDir, `${file}.json`));
  paths.push(path.join(homeDir, '.config', 'openchamber', 'git-identities.json'));
  function portable(stored: StoredGitIdentityProfile) {
    if (stored.sshKey) return null;
    const profile = toPublicGitIdentityProfile(stored);
    if (!profile.signingKey) return jsonObjectSchema.parse(profile);
    const signingKey = signing(profile.signingKey, path, homeDir, false, /[\\/]/);
    return signingKey === undefined ? null : jsonObjectSchema.parse({ ...profile, signingKey });
  }
  const machineBound = () => identities.getProfiles().filter(row => !portable(row)).map(row => logicalKey('git-identity', row.id));
  const sources: Source[] = [
    {
      scopes: () => ['env/user', ...projects.identityIds().map(projectScope)],
      list() {
        const snapshot = environmentStore.readSyncEntries();
        const rows: Row[] = Array.from(entries(snapshot.user), ([name, value]) => [logicalKey('env', 'user', name), value]);
        for (const [id, group] of Object.entries(snapshot.projects ?? {})) {
          if (present(id)) for (const [name, value] of entries(group)) rows.push([logicalKey('env', 'project', id, name), value]);
        }
        return rows;
      },
    },
    {
      scopes: () => ['git-identity'],
      list: () => identities.getProfiles().flatMap(row => {
        const profile = portable(row);
        return profile ? [[logicalKey('git-identity', row.id), profile] as const] : [];
      }),
    },
    {
      scopes: () => ['extension'],
      list: async () => (await sourceControl.listExtensionTokens()).map(row =>
        [logicalKey('extension', row.provider, row.credentialId), jsonObjectSchema.parse(row.value)] as const),
    },
  ];
  async function apply(op: ApplyOp): Promise<ApplyResult> {
    const parts = logicalKeyComponents(op.key);
    const [, id = '', third = '', fourth] = parts;
    switch (kind(parts, isExtensionProviderId)) {
      case 'config': return config.applySecret(op);
      case 'provider': return importStoredApiKey(id, current => checkedChange(op, current, provider));
      case 'extension': return sourceControl.importExtensionToken(id, third, current => checkedChange(op, current, extension));
      case 'env': {
        const project = id === 'project' ? third : null;
        const absent: ApplyResult = { key: op.key, result: 'deferred', reason: 'Project is absent on this device' };
        if (project && !present(project)) return absent;
        return environmentStore.importVariable<ApplyResult>(project, fourth ?? third, current =>
          project && !present(project) ? { result: absent } : checkedChange(op, current, env));
      }
      case 'git-identity': return identities.importProfile<ApplyResult>(id, current => {
        const value = current && portable(current);
        if (current && !value) return { result: { key: op.key, result: 'deferred', reason: 'Git identity has a local key path' } };
        const { result, next } = checkedChange(op, value, jsonObjectSchema);
        if (next === undefined) return { result };
        const profile = next && parsePublicGitIdentityProfile(next, id);
        if (profile?.signingKey) {
          const key = signing(profile.signingKey, path, homeDir, true, /[\\/]/);
          if (!key) return { result: { key: op.key, result: 'rejected', reason: 'Invalid Git identity key path' } };
          profile.signingKey = key;
        }
        return { result, next: profile };
      });
      default: return { key: op.key, result: 'rejected', reason: 'Invalid secret key' };
    }
  }
  return {
    ...adapterOptions('secrets', true), scopeOf, machineBound,
    async list() {
      const providers = readStoredApiKeys().then(({ keys, ambiguous }) => ({
        scopes: [{ id: 'provider', complete: !ambiguous.length }],
        items: Array.from(keys, ([id, value]) => listedRecord(logicalKey('provider', id), 'provider', value)),
      })).catch(() => failed(['provider']));
      const listings = await Promise.all(sources.map(async source => {
        const ids = source.scopes();
        try {
          const values = await source.list();
          return { scopes: ids.map(id => ({ id, complete: id !== 'git-identity' || !machineBound().length })),
            items: values.map(([key, value]) => listedRecord(key, scopeOf(key), value)) };
        } catch { return failed(ids); }
      }));
      listings.push(await providers);
      try {
        const { entries, complete } = config.listSecrets();
        listings.push({ scopes: [{ id: 'config', complete }], items: entries.map(([key, value]) => listedRecord(key, 'config', { value })) });
      } catch { listings.push(failed(['config'])); }
      return { scopes: listings.flatMap(row => row.scopes), items: listings.flatMap(row => row.items) };
    },
    async read(key) {
      try {
        const [type] = logicalKeyComponents(key);
        const source = sources.find(item => item.scopes().includes(type === 'env' ? 'env/user' : scopeOf(key)));
        const rows: Row[] | undefined = type === 'provider'
          ? Array.from((await readStoredApiKeys()).keys, ([id, value]) => [logicalKey('provider', id), value] as const)
          : type === 'config' ? config.listSecrets().entries.map(([id, value]) => [id, { value }] as const) : await source?.list();
        const entry = rows?.find(([id]) => id === key);
        if (entry) return recordItem(entry[1]);
      } catch { throw new Error('Secret store could not be read'); }
      throw new Error('Secret is no longer available');
    },
    apply: ops => Promise.all(ops.map(op => apply(op).catch((): ApplyResult =>
      ({ key: op.key, result: 'deferred', reason: 'Secret store could not apply the item' })))),
    watch(mark) {
      const stops = [environmentStore.subscribeChanges(mark), identities.subscribeChanges(mark), watchFiles(paths, mark),
        config.watch(mark), watchCredentials(mark)];
      return () => { for (const stop of stops) stop(); };
    },
  };
};
