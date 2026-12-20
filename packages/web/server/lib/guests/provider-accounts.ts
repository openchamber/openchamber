import { OpenCode } from '@opencode/client';
import type { CredentialEntry, ProviderInfo } from '@opencode/client';
import type { ServiceProviderAccountActivation, ServiceProviderAccountActivationResult, ServiceProviderAccounts } from '@openchamber/sdk';

import { routeSegments } from '../enterprise-mode.js';
import { LOCATION_PLUGINS_NOT_READY, waitForPluginList } from '../opencode/location-plugins.js';
import type { Application } from '../shared/http-contracts.js';

type ProviderAccountsConnection = {
  buildOpenCodeUrl: (path: string, prefix?: string) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  getDefaultDirectory: () => Promise<string | null>;
  getAccountWrites: () => AccountWrites | null;
};

type AccountWrites = {
  withAccountWrite: <Result>(run: () => Promise<Result>) => Promise<Result>;
  noteAccountSwitch: (accountId: string) => void;
};

const QUEUED_WRITE_GIVE_UP_MS = 15_000;

export class ProviderAccountsError extends Error {
  override name = 'ProviderAccountsError';
}

const integrationId = (provider: ProviderInfo) => provider.integrationID ?? provider.id;

const GO_PROVIDER_ID = 'opencode-go';
const CONSOLE_INTEGRATION_ID = 'opencode';
const strandedGoKey = (credential: CredentialEntry) => (
  credential.integrationID === GO_PROVIDER_ID && credential.value.type === 'key' ? credential.value.key : null
);
const consoleServesGo = (providers: ProviderInfo[]) => (
  providers.some((provider) => provider.id === GO_PROVIDER_ID && provider.integrationID === CONSOLE_INTEGRATION_ID)
);

const accountGroups = (providers: ProviderInfo[], credentials: CredentialEntry[]): ServiceProviderAccounts[] => {
  const byIntegration = new Map<string, ServiceProviderAccounts['accounts']>();
  for (const { id, integrationID, label, active } of credentials) {
    const accounts = byIntegration.get(integrationID) ?? [];
    accounts.push({ id, label, active, plan: null });
    byIntegration.set(integrationID, accounts);
  }
  return providers.flatMap((provider) => {
    const accounts = byIntegration.get(integrationId(provider));
    return accounts?.length ? [{ id: provider.id, name: provider.name, accounts }] : [];
  });
};

export const createProviderAccounts = ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, getDefaultDirectory, getAccountWrites }: ProviderAccountsConnection) => {
  const baseUrl = () => buildOpenCodeUrl('', '').replace(/\/+$/, '');
  const connection = () => {
    const base = baseUrl();
    const headers = getOpenCodeAuthHeaders();
    const signal = AbortSignal.timeout(10_000);
    const client = OpenCode.make({ baseUrl: base, headers });
    const check = () => {
      signal.throwIfAborted();
      if (baseUrl() !== base) throw new ProviderAccountsError('The selected OpenCode changed');
    };
    const providers = async () => {
      const directory = await getDefaultDirectory();
      check();
      if (!directory) throw new ProviderAccountsError('No OpenCode directory is available');
      const scoped = OpenCode.make({ baseUrl: base, headers: { ...headers, 'x-opencode-directory': encodeURIComponent(directory) } });
      let probeError: unknown;
      const ready = await waitForPluginList(async (bounded) => {
        try {
          return (await scoped.plugin.list(undefined, { signal: bounded })).data;
        } catch (error) {
          probeError = error;
          throw error;
        }
      }, signal);
      if (!ready) throw probeError ?? new ProviderAccountsError(LOCATION_PLUGINS_NOT_READY);
      check();
      return (await scoped.provider.list(undefined, { signal })).data;
    };
    return { base, credential: client.credential, providers, check, signal };
  };

  const list = async () => {
    const { credential, providers, check, signal } = connection();
    const available = await providers();
    const stored = await credential.list({ signal });
    check();
    return accountGroups(available, stored);
  };

  const inAccountQueue = <Result>(
    calledAt: number,
    calledBase: string,
    run: (current: ReturnType<typeof connection>, accountWrites: AccountWrites) => Promise<Result>,
  ) => {
    const accountWrites = getAccountWrites();
    if (!accountWrites) throw new ProviderAccountsError('OpenChamber is still starting');
    return accountWrites.withAccountWrite(async () => {
      if (Date.now() - calledAt >= QUEUED_WRITE_GIVE_UP_MS) throw new ProviderAccountsError('Another account switch held the accounts too long');
      const current = connection();
      if (current.base !== calledBase) throw new ProviderAccountsError('The selected OpenCode changed');
      current.check();
      return run(current, accountWrites);
    });
  };

  const activateForUser = async (accountId: string, cancelled: AbortSignal) => {
    const calledAt = Date.now();
    return inAccountQueue(calledAt, baseUrl(), async ({ credential, providers, check, signal }, accountWrites) => {
      cancelled.throwIfAborted();
      const read = async () => (await credential.list({ signal })).find(({ id }) => id === accountId);
      const before = await read();
      check();
      cancelled.throwIfAborted();
      if (!before) return 'missing';
      const strandedKey = strandedGoKey(before);
      const stored = strandedKey === null ? [] : await credential.list({ signal });
      const consoleSignedIn = stored.some((entry) => entry.integrationID === CONSOLE_INTEGRATION_ID);
      if (strandedKey !== null && consoleSignedIn && consoleServesGo(await providers())) {
        cancelled.throwIfAborted();
        const moved = stored.find((entry) => (
          entry.integrationID === CONSOLE_INTEGRATION_ID && entry.value.type === 'key' && entry.value.key === strandedKey
        )) ?? await credential.create(
          { integrationID: CONSOLE_INTEGRATION_ID, label: before.label, value: before.value, activate: true },
          { signal },
        );
        if (!moved.active) await credential.activate({ credentialID: moved.id }, { signal });
        accountWrites.noteAccountSwitch(moved.id);
        await credential.remove({ credentialID: accountId }, { signal: AbortSignal.timeout(10_000) })
          .catch(() => console.warn('[provider-accounts] A moved Go key is still stored in its old place'));
        return 'switched';
      }
      if (before.active) return 'unchanged';
      await credential.activate({ credentialID: accountId }, { signal });
      const after = await read();
      check();
      if (!after?.active) throw new ProviderAccountsError('OpenCode did not confirm the account switch');
      accountWrites.noteAccountSwitch(accountId);
      return 'switched';
    });
  };

  const activate = async (
    { providerId, accountId, expectedActiveAccountId }: ServiceProviderAccountActivation,
    mayActivate: () => Promise<boolean>,
  ): Promise<ServiceProviderAccountActivationResult | 'missing' | 'refused'> => {
    const calledAt = Date.now();
    const lookup = connection();
    const provider = (await lookup.providers()).find(({ id }) => id === providerId);
    if (!provider) return 'missing';
    return inAccountQueue(calledAt, lookup.base, async ({ credential, check, signal }, accountWrites) => {
      const read = async () => accountGroups([provider], await credential.list({ signal }))[0];
      const before = await read();
      if (!await mayActivate()) return 'refused';
      check();
      if (!before?.accounts.some(({ id }) => id === accountId)) return 'missing';
      const active = before.accounts.find((account) => account.active)?.id;
      if (expectedActiveAccountId !== undefined && active !== expectedActiveAccountId) {
        return { status: 'stale', provider: before };
      }
      if (active === accountId) return { status: 'activated', provider: before };
      await credential.activate({ credentialID: accountId }, { signal });
      const after = await read();
      check();
      if (!after?.accounts.some(({ id, active: selected }) => id === accountId && selected)) {
        throw new ProviderAccountsError('OpenCode did not confirm the account switch');
      }
      accountWrites.noteAccountSwitch(accountId);
      return { status: 'activated', provider: after };
    });
  };

  return { list, activate, activateForUser };
};

const credentialActivationOf = (method: string | undefined, requestPath: string) => {
  if (method?.toUpperCase() !== 'POST') return null;
  const segments = routeSegments(requestPath);
  if (segments?.length !== 3) return null;
  const [group = '', credentialID = null, action = ''] = segments;
  const isActivation = group.toLowerCase() === 'credential' && action.toLowerCase() === 'activate';
  return isActivation ? credentialID : null;
};

export const registerProviderAccountRoutes = (
  app: Pick<Application, 'use'>,
  { activateForUser }: Pick<ReturnType<typeof createProviderAccounts>, 'activateForUser'>,
) => {
  app.use('/api', async (req, res, next) => {
    const credentialID = credentialActivationOf(req.method, req.url ?? '');
    if (!credentialID) return next();
    const left = new AbortController();
    let answered = false;
    const answer = () => { answered = true; return res; };
    if (res.destroyed) left.abort();
    res.once('close', () => { if (!answered) left.abort(); });
    try {
      const outcome = await activateForUser(credentialID, left.signal);
      if (left.signal.aborted) return undefined;
      if (outcome === 'missing') return answer().status(404).json({ error: 'The account is no longer stored' });
      return answer().status(204).end();
    } catch (error) {
      if (left.signal.aborted) return undefined;
      if (!(error instanceof ProviderAccountsError)) console.warn('[provider-accounts] An account switch from a client failed in OpenCode');
      return answer().status(502).json({ error: error instanceof ProviderAccountsError ? error.message : 'OpenCode could not switch the account' });
    }
  });
};
