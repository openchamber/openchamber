import { binding } from '../../native.js';
import { hasProperties } from '../shared/guards.js';
import { ownedOriginInstance } from './origin-instance.js';
import { ownedSshInstance } from './ssh-url.js';
import type { AccountStatus, PatAccountAuthOptions as Options } from '../../../contracts/lib/source-control/pat-account-auth.js';
import type { AuthCredential, PublicAuthInstance as Instance } from '../../../contracts/lib/source-control/auth-storage.js';
export type { AccountStatus, Options as PatAccountAuthOptions };
type Create = typeof import('../../../contracts/lib/source-control/pat-account-auth.js').createPatAccountAuth;
type Api = ReturnType<Create>;
type Auth = Api['auth'];
type User = Awaited<ReturnType<Options['verify']>>;
type Session = Parameters<Api['tokenFor']>[0];
type Secrets = WeakMap<Session, { token?: string; login: string; user?: User; sshUrl?: string }>;
type Config = { cli: boolean; pat: boolean; service: boolean; only: boolean; username: boolean; ssh: boolean };
type Choice = { current: boolean; exists: boolean; account: AuthCredential | null; login: string };
type Login = { status: 'usable'; token?: string; user: User; error?: never } |
  { status: 'disabled' | 'gone' | 'unknown'; error?: unknown; user?: never };
type Identity = Parameters<Options['events']['removed']>[0];
type Connected = Parameters<Options['events']['connected']>[0];
type Stored = Awaited<ReturnType<Options['store']['setAccount']>>;
type Checks = { connect: void; version: void; owner: void; activate: never; activateCli: never; ssh: never;
  invalidSsh: never; id: string; isCli: boolean; identity: Identity };
const unsupported = Object.freeze({ available: false, reason: 'unsupported' });
const configure = binding<(options: Options, ssh: boolean) => Config>('forges.patConfig');
const choose = binding<(config: Config, origin: string, instance: Instance, id?: string) => Choice>('forges.patAccount');
const check = binding<<K extends keyof Checks>(config: Config, origin: string, action: K,
  value?: User | string | Awaited<ReturnType<Options['probe']>> | Awaited<ReturnType<NonNullable<Options['ownerElsewhere']>>> |
  Parameters<Options['classifyFailure']>[0]) => Checks[K]>('forges.patCheck');
const present = binding<<T extends 'list' | { user: User } | { failure: unknown; message?: unknown } | null>(
  config: Config, origin: string, instance: Instance, choice: Choice, login: Login | null, result: T) =>
  T extends 'list' ? AccountStatus['accounts'] : AccountStatus>('forges.patStatus');
const event = binding<(config: Config, origin: string, credential: Stored | AuthCredential, user: User,
  accounts?: AuthCredential[]) => Connected & Awaited<ReturnType<Auth['listConnectedAccounts']>>[number]>('forges.patEvent');
const session = binding<(config: Config, origin: string, data: Instance, requested: string, account: AuthCredential | Login | null,
  cli: boolean, secrets: Secrets) => Session>('forges.patSession');
const capability = binding<(config: Config, supported: boolean, login: Login | null,
  missing: typeof unsupported) => Awaited<ReturnType<Auth['capabilities']>>>('forges.patCapability');
const credential = binding<(item: AuthCredential | null) => Awaited<ReturnType<Api['readCredential']>>>('forges.patCredential');
function required<T>(value: T | null | undefined): T {
  if (value == null) throw new TypeError('Missing provider authentication dependency');
  return value;
}

export const createPatAccountAuth: Create = options => {
  const { store, cli, probe, verify, classifyFailure, ownerElsewhere, events, normalizeSshUrl, parseSshUrl } = options;
  const config = configure(options, normalizeSshUrl instanceof Function && parseSshUrl instanceof Function);
  const secrets: Secrets = new WeakMap();
  const identity = (origin: string, id: string) => check(config, origin, 'identity', id);
  const isCli = (origin: string, id: string) => check(config, origin, 'isCli', id);
  const cliId = (origin: string, user: User) => check(config, origin, 'id', user);
  const lookup = (origin: string) => required(required(cli).tokenResult).call(cli, origin);
  async function login(origin: string, instance: Instance): Promise<Login> {
    if (instance.cliDisabled) return { status: 'disabled' };
    if (config.service) {
      try {
        const user = await required(required(cli).status).call(cli, origin);
        return user ? { status: 'usable', user } : { status: 'gone' };
      } catch (error) { return { status: 'unknown', error }; }
    }
    const { gone, token } = await lookup(origin);
    if (gone) return { status: 'gone' };
    if (!token) return { status: 'unknown' };
    try { return { status: 'usable', token, user: await verify(origin, token) }; }
    catch (error) { return { status: classifyFailure(hasProperties(error) ? error : error === null ? null : undefined) === 'invalid-token' ? 'gone' : 'unknown' }; }
  }
  async function usable(origin: string) {
    const result = await login(origin, await store.readInstance(origin));
    return result.status === 'usable' ? result : null;
  }
  const invalidateAccount: Auth['invalidateAccount'] = async ({ instance, accountId, persisted = true }) => {
    await events.invalidated(identity(instance, accountId));
    if (persisted) await store.markAccountInvalid(instance, accountId, 'unauthorized');
    return false;
  };
  async function status(origin: string): Promise<AccountStatus> {
    const instance = await store.readInstance(origin);
    const choice = choose(config, origin, instance);
    const state = config.cli ? await login(origin, instance) : null;
    if (choice.current && !config.only && state?.status === 'gone') {
      await store.setCliActive(origin, false);
      return status(origin);
    }
    const active = choice.current ? null : choice.account;
    if (!active) {
      if (state?.error) throw Object.assign(state.error, { sourceControlAuthUnknown: true });
      return present(config, origin, instance, choice, state, null);
    }
    try {
      const user = config.username ? await verify(origin, active.token, { username: choice.login }) : await verify(origin, active.token);
      return present(config, origin, instance, choice, state, { user });
    } catch (error) {
      const kind = classifyFailure(hasProperties(error) ? error : error === null ? null : undefined);
      if (kind === 'invalid-token') {
        await invalidateAccount({ instance: origin, accountId: active.id });
        return status(origin);
      }
      return present(config, origin, instance, choice, state, { failure: kind, message: hasProperties(error) ? error.message : undefined });
    }
  }
  const resolveAccount: Auth['resolveAccount'] = async ({ instance: origin, accountId = '' }) => {
    const instance = await store.readInstance(origin);
    const choice = choose(config, origin, instance, accountId);
    const explicit = isCli(origin, accountId);
    if (!explicit && (accountId || !choice.current)) return session(config, origin, instance, accountId, choice.account, false, secrets);
    let state: Login;
    if (explicit && !config.service) {
      const token = instance.cliDisabled ? null : (await lookup(origin)).token;
      if (!token) return session(config, origin, instance, accountId, null, true, secrets);
      try { state = { status: 'usable', token, user: await verify(origin, token) }; }
      catch (error) {
        if (classifyFailure(hasProperties(error) ? error : error === null ? null : undefined) === 'invalid-token') await events.invalidated(identity(origin, accountId));
        throw error;
      }
    } else state = await login(origin, instance);
    if (state.error) throw state.error;
    if (explicit && (!state.user || accountId !== cliId(origin, state.user))) {
      await events.invalidated(identity(origin, accountId));
      return session(config, origin, instance, accountId, null, true, secrets);
    }
    return session(config, origin, instance, accountId, state, true, secrets);
  };
  const setCliDisabled: NonNullable<Auth['setCliDisabled']> = async ({ instance, disabled }) => {
    const next = await store.setCliDisabled(instance, disabled);
    return { available: Boolean(await usable(instance)), disabled: next };
  };
  const cliControls: Pick<Auth, 'setCliDisabled'> = config.cli ? { setCliDisabled } : {};
  const auth = Object.freeze<Auth>({
    async capabilities({ instance }) {
      const { supported } = await probe(instance);
      return capability(config, supported, supported && config.cli ? await usable(instance) : null, unsupported);
    },
    status: ({ instance }) => status(instance),
    async accounts({ instance: origin }) {
      if (config.service) return (await status(origin)).accounts;
      const instance = await store.readInstance(origin);
      return present(config, origin, instance, choose(config, origin, instance), null, 'list');
    },
    async connectToken({ instance: origin, token, username }) {
      check(config, origin, 'connect', username);
      const credentials = { username };
      const user = config.username ? { ...await verify(origin, token, credentials), login: required(username) } : await verify(origin, token);
      const info = config.username ? await probe(origin, token, credentials) : await probe(origin, token);
      check(config, origin, 'version', info);
      if (ownerElsewhere) check(config, origin, 'owner', await ownerElsewhere({ origin, version: info.version, edition: info.edition }));
      const saved = await store.setAccount(origin, { token, user, source: 'pat' });
      const instance = await store.readInstance(origin).catch(() => null);
      await events.connected(event(config, origin, saved, user, instance?.accounts ?? []));
      return { connected: true, user };
    },
    async activate({ instance: origin, accountId }) {
      if (isCli(origin, accountId)) {
        const state = await usable(origin);
        if (!state || cliId(origin, state.user) !== accountId) check(config, origin, 'activateCli');
        await store.setCliActive(origin, true);
      } else if (!config.pat || !accountId || !await store.activate(origin, accountId)) check(config, origin, 'activate');
      return status(origin);
    },
    ...cliControls,
    async remove({ instance: origin, accountId }) {
      if (isCli(origin, accountId)) {
        const state = await usable(origin);
        if (!state || cliId(origin, state.user) !== accountId) return { removed: false };
        await events.removed(identity(origin, accountId));
        await store.setCliActive(origin, false);
        return { removed: true };
      }
      if (!choose(config, origin, await store.readInstance(origin), accountId).exists) return { removed: false };
      await events.removed(identity(origin, accountId));
      return { removed: await store.removeAccount(origin, accountId) };
    },
    resolveAccount,
    invalidateAccount,
    async readCurrentAccountId({ instance: origin }) {
      const instance = await store.readInstance(origin);
      const choice = choose(config, origin, instance);
      if (config.service && choice.current) {
        const state = await login(origin, instance);
        if (state.error) throw state.error;
        return state.user ? cliId(origin, state.user) : null;
      }
      if (!config.pat) return null;
      const state = choice.current ? await usable(origin) : null;
      return state ? cliId(origin, state.user) : choice.account?.id ?? null;
    },
    async listInstances() {
      const stored = await store.listInstances?.() ?? [];
      return config.cli ? [...new Set([...stored, ...await required(cli).listInstances()])] : stored;
    },
    readSshUrl: async ({ instance }) => config.ssh ? (await store.readInstance(instance)).sshUrl ?? null : null,
    listSshHosts: async () => config.ssh ? Object.entries(await store.listSshUrls()).map(([instance, sshUrl]) => ({ instance, sshUrl })) : [],
    async setSshUrl({ instance, sshUrl }) {
      if (!config.ssh) check(config, instance, 'ssh');
      let normalized;
      try { normalized = required(normalizeSshUrl)(sshUrl); }
      catch (error) {
        const problem = hasProperties(error) && error.message || 'Invalid SSH URL';
        throw Object.assign(new Error(`${problem}`), { sourceControlResponse: { status: 400, body: { error: problem, code: 'INVALID_SSH_URL' } } });
      }
      await store.setSshUrl(instance, normalized);
      return { sshUrl: normalized };
    },
    async listConnectedAccounts() {
      const accounts = [];
      if (config.pat) for (const origin of await store.listInstances?.() ?? []) {
        for (const account of await store.listAccounts?.(origin) ?? []) {
          if (account?.status === 'valid' && account.credentialId) accounts.push(event(config, origin, account, account.user));
        }
      }
      return accounts;
    },
    ownsHost: input => ownedOriginInstance(input) ?? ownedSshInstance(input),
  });
  return Object.freeze<Api>({
    auth,
    tokenFor: session => secrets.get(session)?.token,
    userFor: session => secrets.get(session)?.user,
    loginFor: session => secrets.get(session)?.login,
    sshUrlFor: session => secrets.get(session)?.sshUrl ?? null,
    readCredential: async ({ instance, credentialId, credentialRevision }) =>
      config.pat ? credential(await store.readAccount(instance, credentialId, credentialRevision)) : null,
  });
};
