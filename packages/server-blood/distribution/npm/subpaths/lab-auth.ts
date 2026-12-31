import { binding } from './native.js';
import { hasProperties } from './lib/shared/guards.js';
import { gitlabDescriptor } from './lib/gitlab/descriptor.js';
import { accountView, cliAccountView } from './lib/gitlab/account-views.js';
import { classifyGitLabFailure } from './lib/gitlab/network.js';
import { verifyGitLabToken } from './lib/gitlab/verify.js';
import { getGlabToken, getGlabTokenResult } from './lib/gitlab/glab-credential.js';
import { confirmGitLabInstance, exchangeGitLabDeviceCode, probeGitLabAuth, refreshGitLabAccessToken,
  resolveGitLabClientId, startGitLabDeviceFlow } from './lib/gitlab/device-flow.js';
import { gitlabSshAddressAuth, rememberSessionSshUrl } from './lib/gitlab/ssh-address.js';
import { isString } from './lib/gitlab/validation.js';
import type { GitLabProviderOptions } from '../contracts/lib/gitlab/provider.js';
import type { AuthCredential, PublicAuthInstance } from '../contracts/lib/source-control/auth-storage.js';

export type CreateProvider = typeof import('../contracts/lib/gitlab/provider.js').createProvider;
export type Provider = ReturnType<CreateProvider>;
type Auth = Provider['auth'];
type Session = Awaited<ReturnType<Auth['resolveAccount']>>;
type Status = Awaited<ReturnType<Auth['status']>>;
type User = Awaited<ReturnType<typeof verifyGitLabToken>>;
type Connected = Parameters<GitLabProviderOptions['events']['connected']>[0];
type Stored = Awaited<ReturnType<NonNullable<GitLabProviderOptions['store']>['setAccount']>>;
type Tokens = WeakMap<Session, string>;
type Cli = { status: 'usable'; user: User } | { status: 'gone' | 'unknown' | 'disabled'; user?: never };
const event = binding<{
  (descriptor: Provider['descriptor'], origin: string, item: Stored, user: User, accounts: AuthCredential[]): Connected;
  (descriptor: Provider['descriptor'], origin: string, item: AuthCredential,
    user: AuthCredential['user']): Awaited<ReturnType<Auth['listConnectedAccounts']>>[number];
}>('forges.patEvent');
const credential = binding<(item: AuthCredential | null) => Awaited<ReturnType<Provider['transport']['readCredential']>>>('forges.patCredential');
const session = binding<(descriptor: Provider['descriptor'], origin: string, id: string, item: AuthCredential | null,
  token: string | null | undefined, user: User | undefined, tokens: Tokens) => Session>('forges.labSession');
const present = binding<<K extends string>(descriptor: typeof gitlabDescriptor, origin: string, instance: PublicAuthInstance,
  id: string | null, cli: User | undefined, state: K, account: typeof accountView, view: typeof cliAccountView,
  user?: User | Parameters<typeof classifyGitLabFailure>[0], scope?: string) =>
    K extends 'list' ? Awaited<ReturnType<Auth['accounts']>> : Status>('forges.labStatus');
const response = (status: number, error: string, code?: string) => Object.assign(new Error(error),
  { sourceControlResponse: { status, body: code ? { error, status: code } : { error } } });
const current = (value: PublicAuthInstance) => value.accounts.find(row => row.id === value.activeAccountId && row.status !== 'invalid') ?? null;
const cliId = (origin: string, user: User) => `${origin}#cli:${user.id}`;

interface LabAuth { auth: Auth; transport: Provider['transport']; tokens: Tokens }
export function labAuth(options: GitLabProviderOptions, descriptor: Provider['descriptor']): LabAuth {
  const { events, readSettings = async () => ({}), fetch: send = fetch, timeoutMs = 10000, execFile, cliTimeoutMs } = options;
  const store = options.store === undefined && options.authStore.section instanceof Function
    ? options.authStore.section('gitlab') : options.store ?? options.authStore;
  const config = { fetch: send, timeoutMs };
  const cliOptions = { execFile, timeoutMs: cliTimeoutMs };
  const tokens: Tokens = new WeakMap();
  const identity = (instance: string, accountId: string) => ({ provider: descriptor.id, instance, accountId });
  const verify = (origin: string, token?: string) => verifyGitLabToken({ origin, token, ...config });
  const announce = async (origin: string, item: Stored, user: User) => {
    if (!item?.credentialId) return;
    const data = await store.readInstance(origin).catch(() => null);
    await events.connected(event(descriptor, origin, item, user, data?.accounts ?? []));
  };
  const invalidateAccount: Auth['invalidateAccount'] = async ({ instance, accountId, persisted = true, renew = true }) => {
    if (persisted && renew && await store.renewAccount?.(instance, accountId)) return true;
    await events.invalidated(identity(instance, accountId));
    if (persisted) await store.markAccountInvalid(instance, accountId, 'unauthorized');
    return false;
  };
  const lookup = async (origin: string): Promise<Cli> => {
    if ((await store.readInstance(origin)).cliDisabled) return { status: 'disabled' };
    const result = await getGlabTokenResult(origin, cliOptions);
    if (result.gone || result.unknown) return { status: result.gone ? 'gone' : 'unknown' };
    try { return { status: 'usable', user: await verify(origin, result.token) }; }
    catch (error) { return { status: hasProperties(error) && 'status' in error && error.status === 401 ? 'gone' : 'unknown' }; }
  };
  const status = async (origin: string, renewed = false): Promise<Status> => {
    const data = await store.readInstance(origin);
    const active = data.cliActive ? null : current(data);
    const cli = await lookup(origin);
    if (data.cliActive && cli.status === 'gone') {
      await store.setCliActive(origin, false);
      return status(origin);
    }
    const show = (state: string, user?: Parameters<typeof classifyGitLabFailure>[0]) =>
      present(gitlabDescriptor, origin, data, active?.id ?? null, cli.user, state, accountView, cliAccountView, user, active?.scope);
    if (!active) {
      if (cli.user && data.cliActive) return show('connected', cli.user);
      if (!cli.user && !data.cliDisabled && !data.cliActive && !await confirmGitLabInstance({ origin, ...config })) return show('unsupported');
      return show('disconnected');
    }
    try { return show('connected', await verify(origin, active.token)); }
    catch (error) {
      const state = classifyGitLabFailure(error);
      if (hasProperties(error) && 'kind' in error && error.kind === 'invalid-token') {
        return status(origin, await invalidateAccount({ instance: origin, accountId: active.id, renew: !renewed }));
      }
      return show(state, error);
    }
  };
  const auth: Auth = Object.freeze<Auth>({
    async capabilities({ instance: origin, noDeviceGrant = false }) {
      const clientId = await resolveGitLabClientId(origin, readSettings);
      const { confirmed, device, pat } = await probeGitLabAuth({ origin, clientId, ...config, glabAvailable: false, noDeviceGrant });
      const cli = confirmed && (await lookup(origin)).user ? { available: true } : { available: false, reason: 'cli-unavailable' };
      return { authentication: confirmed && (device.available || pat.available || cli.available), authenticationMethods: { device, pat, cli } };
    },
    status: ({ instance }) => status(instance),
    async accounts({ instance }) {
      const data = await store.readInstance(instance);
      return present(gitlabDescriptor, instance, data, data.activeAccountId, undefined, 'list', accountView, cliAccountView);
    },
    async startDeviceFlow({ instance: origin }) {
      const clientId = await resolveGitLabClientId(origin, readSettings);
      if (!clientId) throw response(400, 'GitLab OAuth client is not configured', 'invalid-client');
      const data = await startGitLabDeviceFlow({ origin, clientId, ...config });
      const result = { userCode: data.user_code, verificationUri: data.verification_uri, expiresIn: data.expires_in, interval: data.interval };
      if (isString(data.verification_uri_complete)) Object.assign(result, { verificationUriComplete: data.verification_uri_complete });
      return { flow: { deviceCode: data.device_code, clientId, expiresIn: data.expires_in }, result };
    },
    async completeDeviceFlow({ instance: origin, deviceCode, clientId }, { consume }) {
      const data = await exchangeGitLabDeviceCode({ origin, deviceCode, clientId, ...config });
      if (data.status === 'authorization_pending' || data.status === 'slow_down') return { pending: true, body: { connected: false, status: data.status } };
      consume();
      if (data.status !== 'connected') return { pending: false, body: { connected: false, status: data.error, error: data.message } };
      const user = await verify(origin, data.accessToken);
      await announce(origin, await store.setAccount(origin, { token: data.accessToken, user, source: 'oauth',
        scope: data.scope, refreshToken: data.refreshToken, expiresIn: data.expiresIn }), user);
      return { pending: false, body: { connected: true, user, scope: data.scope } };
    },
    async connectToken({ instance, token }) {
      const user = await verify(instance, token);
      await announce(instance, await store.setAccount(instance, { token, user, source: 'pat' }), user);
      return { connected: true, user };
    },
    async activate({ instance, accountId }) {
      if (accountId.startsWith(`${instance}#cli:`)) {
        const { user } = await lookup(instance);
        if (!user || cliId(instance, user) !== accountId) throw response(404, 'GitLab CLI account not found');
        await store.setCliActive(instance, true);
      } else if (!accountId || !await store.activate(instance, accountId)) throw response(404, 'GitLab account not found');
      return status(instance);
    },
    async setCliDisabled({ instance, disabled }) {
      const value = await store.setCliDisabled(instance, disabled);
      return { available: Boolean((await lookup(instance)).user), disabled: value };
    },
    async remove({ instance, accountId }) {
      const data = await store.readInstance(instance);
      const cli = accountId.startsWith(`${instance}#cli:`);
      if (cli) {
        const { user } = await lookup(instance);
        if (!user || cliId(instance, user) !== accountId) return { removed: false };
      } else if (!data.accounts.some(item => item.id === accountId)) return { removed: false };
      await events.removed(identity(instance, accountId));
      if (!cli) return { removed: await store.removeAccount(instance, accountId) };
      await store.setCliActive(instance, false);
      return { removed: true };
    },
    async resolveAccount({ instance, accountId = '' }) {
      const data = await store.readInstance(instance);
      const cli = accountId.startsWith(`${instance}#cli:`);
      const active = cli ? null : accountId ? await store.readAccount(instance, accountId) : data.cliActive ? null : current(data);
      let token = active?.token;
      let user: User | undefined;
      if (!data.cliDisabled && (cli || (!accountId && data.cliActive))) {
        token = await getGlabToken(instance, cliOptions) ?? undefined;
        if (cli && token) {
          try {
            user = await verify(instance, token);
            if (accountId !== cliId(instance, user)) {
              await events.invalidated(identity(instance, accountId));
              token = undefined;
            }
          } catch (error) {
            if (hasProperties(error) && 'kind' in error && error.kind === 'invalid-token') await events.invalidated(identity(instance, accountId));
            throw error;
          }
        }
      }
      return rememberSessionSshUrl(session(descriptor, instance, accountId, active, token, user, tokens), data.sshUrl);
    },
    invalidateAccount,
    refreshOAuthToken: async ({ instance: origin, refreshToken }) =>
      refreshGitLabAccessToken({ origin, refreshToken, clientId: await resolveGitLabClientId(origin, readSettings), ...config }),
    async readCurrentAccountId({ instance }) {
      const data = await store.readInstance(instance);
      const user = data.cliActive ? (await lookup(instance)).user : null;
      return user ? cliId(instance, user) : current(data)?.id ?? null;
    },
    listInstances: async () => await store.listInstances?.() ?? [],
    async listConnectedAccounts() {
      const items = [];
      for (const origin of await store.listInstances?.() ?? []) {
        for (const item of await store.listAccounts?.(origin) ?? []) {
          if (item?.status === 'valid' && item.credentialId) items.push(event(descriptor, origin, item, item.user));
        }
      }
      return items;
    },
    ...gitlabSshAddressAuth(store),
  });
  const transport: Provider['transport'] = Object.freeze<Provider['transport']>({
    readCredential: async ({ instance, credentialId, credentialRevision }) =>
      credential(await store.readAccount(instance, credentialId, credentialRevision)),
  });
  return { auth, transport, tokens };
}
