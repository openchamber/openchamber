import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { authFile, authUser, credential, invalid, validText } from '../../git-auth-file.js';
import { withSourceControlFileLock } from './file-lock.js';
import { hasSourceControlErrorCode } from './input-guards.js';
import { normalizeOriginInstance } from './origin-instance.js';
import { isExtensionProviderId, isProviderId } from './provider-id.js';
import type { AuthCredential, AuthInstance, AuthStoreOptions, ExtensionToken, GitHubAccountInput,
  OriginAccountInput, PublicAuthInstance } from '../../../contracts/lib/source-control/auth-storage.js';

export type * from '../../../contracts/lib/source-control/auth-storage.js';
type Factory = typeof import('../../../contracts/lib/source-control/auth-storage.js').createSourceControlAuthStore;
type GitHubAccount = Awaited<ReturnType<ReturnType<Factory>['github']['setAccount']>>;
const view = binding<(<T extends AuthCredential>(item: AuthInstance<T>) => PublicAuthInstance<T>)>('git.authView');
const githubAccount = (row: AuthCredential): row is GitHubAccount => row.accessToken !== undefined && row.accountId !== undefined;
function checkedGithub(row: AuthCredential) {
  if (!githubAccount(row)) throw invalid();
  return row;
}
const edit = binding<(item: AuthInstance, op: string, value: unknown, github: boolean, extra?: unknown) =>
  { changed: boolean; value: boolean }>('git.authEdit');
const empty = <T extends AuthCredential = AuthCredential>(): AuthInstance<T> => ({ activeCredentialId: null, credentials: [], cliDisabled: false, cliActive: false });
const find = <T extends AuthCredential>(item: AuthInstance<T> | undefined, id: unknown) => item?.credentials.find(row => row.credentialId === id);
function valid<T extends AuthCredential>(item: AuthInstance<T> | undefined, id: unknown, revision?: number | null) {
  const row = find(item, id);
  return row?.status === 'valid' && (revision === undefined || row.revision === revision) ? row : null;
}
function retain(records: Record<string, AuthInstance>, name: string, item: AuthInstance) {
  if (item.credentials.length || item.cliDisabled || item.cliActive || item.sshUrl) records[name] = item;
  else delete records[name];
}
function expiry(seconds: number | undefined, now: () => number) {
  return seconds && Number.isFinite(seconds) && seconds > 0 ? now() + seconds * 1000 : undefined;
}

export function createSourceControlAuthStore(options: AuthStoreOptions): ReturnType<Factory> {
  const { filePath, fsImpl, refreshOAuthToken, now = Date.now } = options;
  const { change, read } = authFile(options);
  const pending = new Map<string, Promise<boolean>>();
  function renew(provider: string, origin: string, id: string, spent: string) {
    if (!(refreshOAuthToken instanceof Function)) return Promise.resolve(false);
    const key = [provider, origin, id].join('\0');
    const same = pending.get(key);
    if (same) return same;
    const task = withSourceControlFileLock(`${filePath}.renew.lock`, async () => {
      const current = await read(doc => valid(doc.entries(provider)[origin], id));
      if (!current) return false;
      if (current.refreshToken !== spent) return true;
      let next;
      try { next = await refreshOAuthToken({ provider, origin, refreshToken: spent }); } catch { return false; }
      if (!validText(next?.accessToken)) return false;
      return change(doc => {
        const row = find(doc.entries(provider)[origin], id);
        if (row?.refreshToken !== spent) return { changed: false, value: false };
        row.token = next.accessToken;
        if (validText(next.refreshToken)) row.refreshToken = next.refreshToken;
        const time = expiry(next.expiresIn, now);
        if (time === undefined) delete row.expiresAt;
        else row.expiresAt = time;
        return { changed: true, value: true };
      });
    }, { fsImpl, waitMs: 15000 }).finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  }
  async function refresh(provider: string, origin: string, id?: string) {
    if (!(refreshOAuthToken instanceof Function)) return;
    const rows = await read(doc => doc.entries(provider)[origin]?.credentials ?? []);
    await Promise.all(rows.map(async row => {
      if ((id && id !== row.credentialId) || row.status !== 'valid' || row.source !== 'oauth' || !row.refreshToken ||
          row.expiresAt === undefined || row.expiresAt - now() >= 300000) return;
      try { await renew(provider, origin, row.credentialId, row.refreshToken); }
      catch (error) { if (!hasSourceControlErrorCode(error) || error.code !== 'SOURCE_CONTROL_LOCK_BUSY') throw error; }
    }));
  }
  function common<T extends AuthCredential>(provider: string, instance: (item: AuthInstance) => AuthInstance<T>) {
    const github = provider === 'github';
    const update = (origin: string, op: string, value: unknown, extra?: unknown) => change(doc => {
      const records = doc.entries(provider);
      const item = records[origin] ?? empty();
      const result = edit(item, op, value, github, extra);
      retain(records, origin, item);
      return result;
    }, op === 'remove');
    return {
      listInstances: () => read(doc => Object.keys(doc.entries(provider))),
      listAccounts: (origin: string) => read(doc => instance(doc.entries(provider)[origin] ?? empty()).credentials),
      async readInstance(origin: string) {
        if (!github) await refresh(provider, origin);
        return read(doc => view(instance(doc.entries(provider)[origin] ?? empty())));
      },
      async readAccount(origin: string, id: string, revision?: number | null) {
        if (!github) await refresh(provider, origin, id);
        return read(doc => valid(instance(doc.entries(provider)[origin] ?? empty()), id, revision));
      },
      activate: (origin: string, id: string) => update(origin, 'activate', id),
      removeAccount: (origin: string, id: string) => update(origin, 'remove', id),
      markAccountInvalid: (origin: string, id: unknown, reason = 'unauthorized') => update(origin, 'invalidate', id, reason),
      setCliDisabled: (origin: string, disabled: boolean) => update(origin, 'disable', disabled),
      setCliActive: (origin: string, active: boolean, login?: string | null) => update(origin, 'cli', active, login),
    };
  }
  function add(provider: string, origin: string, input: OriginAccountInput | GitHubAccountInput) {
    return change(doc => {
      const github = provider === 'github';
      const extension = isExtensionProviderId(provider);
      const user = authUser(input.user, extension);
      const { source, scope = '' } = input;
      const credentialId = `occred:v1:${provider}:${randomUUID()}:r1`;
      const base = { credentialId, revision: 1, providerUserId: `${origin}#${user.id}` };
      const fields = { user, source, status: 'valid' };
      const data = 'accessToken' in input
        ? { ...base, accessToken: input.accessToken, scope, tokenType: input.tokenType === undefined ? 'bearer' : input.tokenType,
          createdAt: Date.now(), ...fields }
        : { ...base, token: input.token, user, source, scope, status: 'valid' };
      const row = credential(data, origin, github, extension);
      if (!github && source === 'oauth' && 'token' in input) {
        if (validText(input.refreshToken)) row.refreshToken = input.refreshToken;
        const time = expiry(input.expiresIn, now);
        if (time !== undefined) row.expiresAt = time;
      }
      const records = doc.entries(provider);
      edit(records[origin] ??= empty(), 'add', row, github);
      return { changed: true, value: row };
    }, true);
  }
  const originApi = (provider: string) => Object.freeze({
    ...common(provider, item => item),
    listSshUrls: () => read(doc => Object.fromEntries(Object.entries(doc.entries(provider))
      .flatMap(([name, row]) => row.sshUrl ? [[name, row.sshUrl]] : []))),
    async renewAccount(origin: string, id: string) {
      if (!(refreshOAuthToken instanceof Function)) return false;
      const current = await read(doc => valid(doc.entries(provider)[origin], id));
      return current?.refreshToken ? renew(provider, origin, id, current.refreshToken) : false;
    },
    async setAccount(origin: string, input: OriginAccountInput) {
      const row = await add(provider, origin, input);
      if (row.token === undefined) throw invalid();
      return row;
    },
    setSshUrl: (origin: string, address: string | null) => change(doc => {
      if (address !== null && !validText(address)) throw invalid();
      const records = doc.entries(provider);
      const row = records[origin] ?? empty();
      const changed = row.sshUrl !== (address ?? undefined);
      if (address) row.sshUrl = address;
      else delete row.sshUrl;
      retain(records, origin, row);
      return { changed, value: address };
    }),
  });
  const sections = new Map<string, ReturnType<typeof originApi>>();
  function section(provider: string) {
    if (!isProviderId(provider) || provider === 'github') throw new Error(`Source control auth section is invalid: ${provider}`);
    const api = sections.get(provider) ?? originApi(provider);
    sections.set(provider, api);
    return api;
  }
  function importExtensionToken<T>(provider: string, id: string, callback: (old: ExtensionToken | null) =>
    { result: T; next?: ExtensionToken | null }) {
    return change(doc => {
      if (!isExtensionProviderId(provider) || !validText(id)) throw invalid();
      const records = doc.entries(provider);
      const name = Object.keys(records).find(key => find(records[key], id));
      const previous = name ? records[name] : undefined;
      const old = find(previous, id);
      if (old && old.source !== 'pat') throw invalid();
      const { result, next } = callback(name && old?.token
        ? { origin: name, token: old.token, user: old.user, scope: old.scope } : null);
      if (next === undefined) return { changed: false, value: result };
      const active = previous?.activeCredentialId === id;
      if (name && previous) {
        edit(previous, 'remove', id, false);
        retain(records, name, previous);
      }
      if (next) {
        const { origin, token, scope } = next;
        if (normalizeOriginInstance(origin, { label: 'Extension' }) !== origin || !validText(token)) throw invalid();
        const user = authUser(next.user, true);
        const item = records[origin] ??= empty();
        item.credentials.push(credential({ credentialId: id, revision: (old?.revision ?? 0) + 1,
          providerUserId: `${origin}#${user.id}`, token, user, scope, source: 'pat', status: 'valid' }, origin, false, true));
        if (!item.activeCredentialId || (active && name === origin)) item.activeCredentialId = id;
      }
      return { changed: true, value: result };
    });
  }
  const github: ReturnType<Factory>['github'] = Object.freeze({
    ...common('github', item => {
      if (!item.credentials.every(githubAccount)) throw invalid();
      return { ...item, credentials: item.credentials };
    }),
    readAccountAnyInstance: (id: string | undefined, revision?: number) => read(doc => {
      for (const [host, item] of Object.entries(doc.entries('github'))) {
        const account = valid(item, id, revision);
        if (account) return { ...checkedGithub(account), host };
      }
      return null;
    }),
    setAccount: async (host: string, input: GitHubAccountInput) => checkedGithub(await add('github', host, input)),
  });
  return Object.freeze({
    listExtensionTokens: () => read(doc => Object.keys(doc.providers).filter(isExtensionProviderId).flatMap(provider =>
      Object.entries(doc.entries(provider)).flatMap(([origin, item]) => item.credentials.flatMap(row =>
        row.source === 'pat' && row.token ? [{ provider, credentialId: row.credentialId,
          value: { origin, token: row.token, user: row.user, scope: row.scope } }] : [])))),
    importExtensionToken,
    listOAuthAccounts: () => read(doc => ['github', 'gitlab', 'gitea', 'forgejo'].flatMap(provider =>
      Object.entries(doc.entries(provider)).flatMap(([instance, item]) => item.credentials.flatMap(row =>
        row.status === 'valid' && row.source === 'oauth'
          ? [{ provider, instance, account: row.providerUserId, label: row.user.login }] : [])))),
    ...section('gitlab'),
    section,
    async dropSection(provider: string) {
      if (!isExtensionProviderId(provider)) throw new Error(`Source control auth section cannot be dropped: ${provider}`);
      return change(doc => {
        const changed = Object.hasOwn(doc.providers, provider);
        delete doc.providers[provider];
        return { changed, value: changed };
      });
    },
    github,
  });
}
