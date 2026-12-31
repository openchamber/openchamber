import { OpenCode, type CredentialEntry, type ProviderInfo } from '@opencode/client';
import type { ServiceProviderAccounts } from '@openchamber/sdk';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/guests/provider-accounts.js';
import { routeSegments } from '../enterprise-mode.js';
import { LOCATION_PLUGINS_NOT_READY, waitForPluginList } from '../opencode/location-plugins.js';

type Accounts = ReturnType<typeof API.createProviderAccounts>;
type Writes = NonNullable<ReturnType<Parameters<typeof API.createProviderAccounts>[0]['getAccountWrites']>>;
const groups = binding<(providers: ProviderInfo[], entries: CredentialEntry[]) => ServiceProviderAccounts[]>('spaces.providerGroups');
export class ProviderAccountsError extends Error {
  override name = 'ProviderAccountsError';
}
const switchedServer = () => new ProviderAccountsError('The selected OpenCode changed');
const unconfirmed = () => new ProviderAccountsError('OpenCode did not confirm the account switch');

export const createProviderAccounts: typeof API.createProviderAccounts = options => {
  const url = () => options.buildOpenCodeUrl('', '').replace(/\/+$/, '');
  function connect() {
    const baseUrl = url();
    const headers = options.getOpenCodeAuthHeaders();
    const signal = AbortSignal.timeout(10000);
    const { credential } = OpenCode.make({ baseUrl, headers });
    const check = () => {
      signal.throwIfAborted();
      if (url() !== baseUrl) throw switchedServer();
    };
    async function providers() {
      const directory = await options.getDefaultDirectory();
      check();
      if (!directory) throw new ProviderAccountsError('No OpenCode directory is available');
      const client = OpenCode.make({ baseUrl, headers: { ...headers, 'x-opencode-directory': encodeURIComponent(directory) } });
      let failure;
      const ready = await waitForPluginList(async bounded => {
        try { return (await client.plugin.list(undefined, { signal: bounded })).data; }
        catch (error) { failure = error; throw error; }
      }, signal);
      if (!ready) throw failure ?? new ProviderAccountsError(LOCATION_PLUGINS_NOT_READY);
      check();
      return (await client.provider.list(undefined, { signal })).data;
    }
    return { baseUrl, providers, check, credential, signal };
  }
  async function list() {
    const { providers, credential, signal, check } = connect();
    const catalog = await providers();
    const entries = await credential.list({ signal });
    check();
    return groups(catalog, entries);
  }
  function enqueue<T>(start: number, base: string, run: (client: ReturnType<typeof connect>, writes: Writes) => Promise<T>) {
    const writes = options.getAccountWrites();
    if (!writes) throw new ProviderAccountsError('OpenChamber is still starting');
    return writes.withAccountWrite(async () => {
      if (Date.now() - start >= 15000) throw new ProviderAccountsError('Another account switch held the accounts too long');
      const client = connect();
      if (client.baseUrl !== base) throw switchedServer();
      client.check();
      return run(client, writes);
    });
  }
  const activate: Accounts['activate'] = async ({ providerId, accountId, expectedActiveAccountId }, mayActivate) => {
    const start = Date.now();
    const lookup = connect();
    const provider = (await lookup.providers()).find(item => item.id === providerId);
    if (!provider) return 'missing';
    return enqueue<Awaited<ReturnType<Accounts['activate']>>>(start, lookup.baseUrl, async ({ signal, credential, check }, writes) => {
      const read = async () => groups([provider], await credential.list({ signal }))[0];
      const before = await read();
      if (!await mayActivate()) return 'refused';
      check();
      if (!before?.accounts.some(account => account.id === accountId)) return 'missing';
      const current = before.accounts.find(account => account.active)?.id;
      if (expectedActiveAccountId !== undefined && expectedActiveAccountId !== current) return { status: 'stale', provider: before };
      if (current === accountId) return { status: 'activated', provider: before };
      await credential.activate({ credentialID: accountId }, { signal });
      const after = await read();
      check();
      if (!after?.accounts.some(account => account.active && account.id === accountId)) throw unconfirmed();
      writes.noteAccountSwitch(accountId);
      return { status: 'activated', provider: after };
    });
  };
  const activateForUser: Accounts['activateForUser'] = async (credentialID, cancel) =>
    enqueue<Awaited<ReturnType<Accounts['activateForUser']>>>(Date.now(), url(), async ({ signal, check, credential, providers }, writes) => {
      cancel.throwIfAborted();
      const read = async () => (await credential.list({ signal })).find(entry => entry.id === credentialID);
      const before = await read();
      check();
      cancel.throwIfAborted();
      if (!before) return 'missing';
      if (before.integrationID === 'opencode-go' && before.value.type === 'key') {
        const { value, label } = before;
        const accounts = (await credential.list({ signal })).filter(entry => entry.integrationID === 'opencode');
        if (accounts.length && (await providers()).some(item => item.id === 'opencode-go' && item.integrationID === 'opencode')) {
          cancel.throwIfAborted();
          const target = accounts.find(entry => entry.value.type === 'key' && entry.value.key === value.key)
            ?? await credential.create({ integrationID: 'opencode', label, value, activate: true }, { signal });
          if (!target.active) await credential.activate({ credentialID: target.id }, { signal });
          writes.noteAccountSwitch(target.id);
          await credential.remove({ credentialID }, { signal: AbortSignal.timeout(10000) })
            .catch(() => console.warn('[provider-accounts] A moved Go key is still stored in its old place'));
          return 'switched';
        }
      }
      if (before.active) return 'unchanged';
      await credential.activate({ credentialID }, { signal });
      const after = await read();
      check();
      if (!after?.active) throw unconfirmed();
      writes.noteAccountSwitch(credentialID);
      return 'switched';
    });
  return { list, activate, activateForUser };
};
export const registerProviderAccountRoutes: typeof API.registerProviderAccountRoutes = (app, { activateForUser }) => {
  app.use('/api', async (req, res, next) => {
    const parts = req.method?.toUpperCase() === 'POST' && routeSegments(req.url ?? '');
    if (!parts || parts.length !== 3 || parts[0]?.toLowerCase() !== 'credential' ||
      parts[2]?.toLowerCase() !== 'activate' || !parts[1]) return next();
    const cancel = new AbortController();
    const abort = () => cancel.abort();
    if (res.destroyed) abort();
    res.once('close', abort);
    try {
      const result = await activateForUser(parts[1], cancel.signal);
      if (cancel.signal.aborted) return;
      res.off('close', abort);
      if (result === 'missing') return res.status(404).json({ error: 'The account is no longer stored' });
      return res.status(204).end();
    } catch (error) {
      if (cancel.signal.aborted) return;
      res.off('close', abort);
      const known = error instanceof ProviderAccountsError;
      if (!known) console.warn('[provider-accounts] An account switch from a client failed in OpenCode');
      return res.status(502).json({ error: known ? error.message : 'OpenCode could not switch the account' });
    }
  });
};
