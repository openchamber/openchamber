import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { binding } from '../../native.js';
import { updateRawSettingsFile } from '../settings/settings-update-read.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { publishFileChange } from '../shared/file-publication.js';
import { parseJsonFileText } from '../shared/json-values.js';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import type { AuthSection, GitHubCredential, GitHubCredentialInvalidation, PublicAuthInstance } from '../../../contracts/lib/source-control/auth-storage.js';

type API = typeof import('../../../contracts/lib/github/auth.js');
type Store = ReturnType<API['createGitHubAuthStore']>;
type Results = {
  list: Awaited<ReturnType<Store['listAccounts']>>;
  oauth: Awaited<ReturnType<Store['listOAuthAccounts']>>;
  set: Awaited<ReturnType<Store['setAccount']>>;
  read: Awaited<ReturnType<Store['readAccountAnyInstance']>>;
  get: Awaited<ReturnType<Store['getActiveForHost']>>;
  activate: boolean; invalidate: boolean; remove: boolean; disable: boolean; cli: boolean;
};
type Settings = { scope: string; client: string; disabled: boolean; active: boolean; login: string | null; activate: void; disable: void };
type Instances = AuthSection<GitHubCredential>['instances'];
const parse = binding<(doc: unknown) => Instances>('ghc.parse');
const serialize = binding<(state: Instances) => object>('ghc.serialize');
const change = binding<<K extends keyof Results>(state: Instances, key: K, host: unknown, value: unknown, extra: unknown, uuid: typeof randomUUID) => [boolean, Results[K]]>('ghc.change');
const accounts = binding<(instance: PublicAuthInstance<GitHubCredential>) => Results['list']>('ghc.public');
const settings = binding<<K extends keyof Settings>(doc: unknown, key: K, value?: unknown, login?: unknown) => Settings[K]>('ghc.settings');
const dataDir = openChamberDataDir();
const config = join(dataDir, 'settings.json');
const local = (host: unknown) => (String(host ?? '').trim().toLowerCase() || 'github.com') === 'github.com';
export const GH_CLI_ACCOUNT_ID = 'gh-cli';
export const githubCliAccountId = (id: number) => Number.isInteger(id) ? `github.com#cli:${id}` : '';

export const createGitHubAuthStore: API['createGitHubAuthStore'] = ({ filePath, fsImpl = fs, lockWaitMs = 2000 } = {}) => {
  if (typeof filePath !== 'string' || !filePath || filePath !== filePath.trim() || /[\0\r\n]/.test(filePath)) {
    throw new TypeError('GitHub auth file path is required');
  }
  const path = filePath;
  let queue = Promise.resolve();
  async function write(state: Instances, user: boolean) {
    await fsImpl.mkdir(dirname(path), { recursive: true });
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      await fsImpl.writeFile(temp, `${JSON.stringify(serialize(state), null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await fsImpl.chmod(temp, 0o600);
      await fsImpl.rename(temp, path);
    } catch (error) {
      await fsImpl.rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
    publishFileChange(path, user);
  }
  async function read() {
    let encoded: string;
    try { encoded = await fsImpl.readFile(path, 'utf8'); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return parse(undefined);
      throw error;
    }
    let raw: unknown;
    try { raw = JSON.parse(encoded); }
    catch (cause) { throw Object.assign(new Error('GitHub auth storage is invalid', { cause }), { code: 'INVALID_GITHUB_AUTH' }); }
    const state = parse(raw);
    if (!raw || typeof raw !== 'object' || !Object.hasOwn(raw, 'version')) await write(state, false);
    return state;
  }
  function transact<K extends keyof Results>(op: K, host?: unknown, value?: unknown, extra?: unknown): Promise<Results[K]> {
    const result = queue.then(() => withSourceControlFileLock(`${path}.lock`, async () => {
      const state = await read();
      const [dirty, answer] = change(state, op, host, value, extra, randomUUID);
      if (dirty) await write(state, op === 'set' || op === 'remove');
      return answer;
    }, { fsImpl, waitMs: lockWaitMs }));
    queue = result.then(() => undefined, () => undefined);
    return result;
  }
  return Object.freeze<Store>({
    getActiveForHost: host => transact('get', host),
    listAccountsForHost: host => transact('list', host),
    readAccountAnyInstance: (id, revision) => transact('read', null, id, revision),
    setAccountForHost: (host, input) => transact('set', host, input),
    activateForHost: (host, id) => transact('activate', host, id),
    markInvalidForHost: (host, id, reason) => transact('invalidate', host, id, reason),
    removeAccountForHost: (host, id) => transact('remove', host, id),
    setCliDisabledForHost: (host, disabled) => transact('disable', host, disabled),
    setCliActiveForHost: (host, active, login) => transact('cli', host, active, login),
    listOAuthAccounts: () => transact('oauth'), listAccounts: () => transact('list'),
    setAccount: input => transact('set', null, input),
    markInvalid: (id, reason) => transact('invalidate', null, id, reason),
  });
};

const store = createGitHubAuthStore({ filePath: join(dataDir, 'github-auth.json') });
function remote() {
  return createSourceControlAuthStore({ filePath: join(openChamberDataDir(), 'source-control-auth.json') }).github;
}
function readSettings() {
  try { return parseJsonFileText(readFileSync(config, 'utf8')) || {}; } catch { return {}; }
}
export const getGitHubClientId = () => settings(readSettings(), 'client', process.env.OPENCHAMBER_GITHUB_CLIENT_ID);
export const getGitHubScopes = () => settings(readSettings(), 'scope', process.env.OPENCHAMBER_GITHUB_SCOPES);
export const isGhCliDisabled = () => settings(readSettings(), 'disabled');
export const setGhCliDisabled: API['setGhCliDisabled'] = value => updateRawSettingsFile(config, doc => settings(doc, 'disable', value));
export const setGhCliActive: API['setGhCliActive'] = (value, login) => updateRawSettingsFile(config, doc => settings(doc, 'activate', value, login));
export const isGhCliDisabledForHost: API['isGhCliDisabledForHost'] = async host => local(host) ? isGhCliDisabled() : (await remote().readInstance(host)).cliDisabled;
export const isGhCliActiveForHost: API['isGhCliActiveForHost'] = async host => local(host) ? settings(readSettings(), 'active') : (await remote().readInstance(host)).cliActive;
export const setGhCliDisabledForHost: API['setGhCliDisabledForHost'] = (host, value) => local(host) ? setGhCliDisabled(value) : remote().setCliDisabled(host, value);
export const setGhCliActiveForHost: API['setGhCliActiveForHost'] = (host, value, login) => local(host) ? setGhCliActive(value, login) : remote().setCliActive(host, value, login);
export const getGhCliLoginForHost: API['getGhCliLoginForHost'] = async host => {
  if (local(host)) return settings(readSettings(), 'login');
  const { cliActive, cliLogin } = await remote().readInstance(host);
  return settings({ ghCliActive: cliActive, ghCliLogin: cliLogin }, 'login');
};
async function activeAccount(host: string) {
  const api = remote();
  const { activeAccountId } = await api.readInstance(host);
  return activeAccountId ? api.readAccount(host, activeAccountId) : null;
}
export const getGitHubAuth = (host?: string | null) => local(host) ? store.getActiveForHost(host) : activeAccount(host ?? '');
export const getGitHubAuthForHost = (host: string) => getGitHubAuth(host);
export const getGitHubAuthAccounts = () => store.listAccounts();
export const getGitHubAuthAccountsForHost: API['getGitHubAuthAccountsForHost'] = async host => local(host)
  ? store.listAccountsForHost(host) : accounts(await remote().readInstance(host));
export const getGitHubAuthByAccountId: API['getGitHubAuthByAccountId'] = async (id, revision) =>
  await remote().readAccountAnyInstance(id, revision) ?? store.readAccountAnyInstance(id, revision);
async function select<T>(result: Promise<T>) {
  const selected = await result;
  const doc = readSettings();
  if (selected && typeof doc === 'object' && 'ghCliActive' in doc && doc.ghCliActive) await setGhCliActive(false);
  return selected;
}
export const setGitHubAuth: API['setGitHubAuth'] = async input => {
  if (input.accountId !== undefined) throw new Error('GitHub credential IDs are server assigned');
  return select(store.setAccount(input));
};
export const setGitHubAuthForHost: API['setGitHubAuthForHost'] = async (host, input) => local(host)
  ? select(store.setAccountForHost(host, input)) : remote().setAccount(host, { ...input, source: input.source ?? 'oauth' });
export const activateGitHubAuthForHost: API['activateGitHubAuthForHost'] = async (host, id) => local(host)
  ? select(store.activateForHost(host, id)) : remote().activate(host, id);
export const markGitHubAuthAccountInvalid: API['markGitHubAuthAccountInvalid'] = (id, reason = 'unauthorized') => store.markInvalid(id, reason);
export const markGitHubAuthAccountInvalidForHost: API['markGitHubAuthAccountInvalidForHost'] = (host, id, reason = 'unauthorized') => {
  if (local(host)) return store.markInvalidForHost(host, id, reason);
  const api: GitHubCredentialInvalidation<unknown, unknown> = remote();
  return api.markAccountInvalid(host, id, reason);
};
export const removeGitHubAuthAccountForHost: API['removeGitHubAuthAccountForHost'] = async (host, id) => local(host)
  ? store.removeAccountForHost(host, id) : remote().removeAccount(host, id);
