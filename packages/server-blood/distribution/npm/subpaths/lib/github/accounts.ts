import { binding } from '../../native.js';
import * as auth from './auth.js';
import { startDeviceFlow, exchangeDeviceCode } from './device-flow.js';
import { readGhCliToken } from './gh-cli-credential.js';
import { findGhCliLogin, readGhCliLogins } from './gh-cli-logins.js';
import { hasStoredGhLogin, isTrustedGitHubHostOrStored, storedGhLoginUser } from './host-trust.js';
import { mapAccount } from './mappers.js';

type API = typeof import('../../../contracts/lib/github/accounts.js');
type Methods = ReturnType<API['createGitHubAccounts']>;
type Operation = keyof Methods;
type Result<K extends Operation> = Awaited<ReturnType<Methods[K]>>;
type Email = { skip: boolean; choose: string | null; failed: void };
const email = binding<<K extends keyof Email>(op: K, cache: Map<string, number>, key: string, value?: unknown) => Email[K]>('ghc.email');
const guard = binding<<K extends Operation>(error: unknown, frame: { op: K }, isError: boolean) => Result<K>>('ghc.guard');
type Events = NonNullable<Parameters<API['createGitHubAccounts']>[0]['events']>;
type AccountEvent = { [K in keyof Events]: [K, ...Parameters<Events[K]>] }[keyof Events];

export const createGitHubAccounts: API['createGitHubAccounts'] = ({ createOctokit: load, events, fetch, timeoutMs }) => {
  const unavailable = new Map<string, number>();
  const createOctokit = async (token: string, accountId: string, host: string) => (await load())(token, accountId, host);
  async function summary(token: string, accountId: string, host: string) {
    const client = await createOctokit(token, accountId, host);
    const { data } = await client.rest.users.getAuthenticated();
    const key = client.openChamberCacheIdentity || '';
    let address = data.email ?? null;
    if (!address && !email('skip', unavailable, key)) {
      try {
        const reply = await client.rest.users.listEmailsForAuthenticatedUser({ per_page: 100 });
        address = email('choose', unavailable, key, reply?.data);
      } catch (error) { email('failed', unavailable, key, error); }
    }
    return { login: data.login, id: data.id, avatarUrl: data.avatar_url, name: typeof data.name === 'string' ? data.name : null, email: address };
  }
  const api = {
    ...auth, summary, readGhCliToken, findGhCliLogin, readGhCliLogins, createOctokit, mapAccount,
    hasStoredGhLogin, isTrustedGitHubHostOrStored, storedGhLoginUser, cliId: /^([^#]+)#cli:(\d+)$/,
    hasCloudLogin: () => hasStoredGhLogin('github.com') || Boolean(process.env.GH_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim()),
    start: (clientId: string, scope: string) => startDeviceFlow({ clientId, scope, fetch, timeoutMs }),
    exchange: (clientId: string, deviceCode: string) => exchangeDeviceCode({ clientId, deviceCode, fetch, timeoutMs }),
    event(...[name, payload]: AccountEvent) {
      if (!events) throw new TypeError('GitHub account events are unavailable');
      if (name === 'connected') return events.connected(payload);
      if (name === 'removed') return events.removed(payload);
      if (name === 'invalidated') return events.invalidated(payload);
      throw new TypeError('Invalid GitHub account event');
    },
  };
  const step = binding<<K extends Operation>(frame: { op: K }, value: unknown, failed: boolean) =>
    [null, Result<K>] | [keyof typeof api, unknown[]]>('ghc.accounts');
  async function run<K extends Operation>(op: K, input: { instance: string }, consume?: () => void): Promise<Result<K>> {
    const frame = { api, op, input, host: input.instance, consume, step: 'start' };
    let value: unknown;
    let failed = false;
    try {
      for (;;) {
        const [action, args] = step(frame, value, failed);
        if (action === null) return args;
        const callback: unknown = Object.hasOwn(api, action) ? api[action] : undefined;
        if (typeof callback !== 'function') throw new TypeError(`Invalid account callback: ${action}`);
        try {
          value = await callback.apply(api, args);
          failed = false;
        } catch (error) { value = error; failed = true; }
      }
    } catch (error) {
      if (op === 'capabilities' || op === 'startDeviceFlow') throw error;
      return guard(error, frame, error instanceof Error);
    }
  }
  return Object.freeze<Methods>({
    capabilities: input => run('capabilities', input), status: input => run('status', input),
    accounts: input => run('accounts', input), startDeviceFlow: input => run('startDeviceFlow', input),
    completeDeviceFlow: (input, { consume }) => run('completeDeviceFlow', input, consume),
    connectToken: input => run('connectToken', input), activate: input => run('activate', input),
    setCliDisabled: input => run('setCliDisabled', input), remove: input => run('remove', input),
  });
};
