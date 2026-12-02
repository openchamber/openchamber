import { OpenCode } from '@opencode/client';
import type { CredentialEntry, ProviderInfo } from '@opencode/client';
import type { ServiceProviderAccountActivation, ServiceProviderAccountActivationResult, ServiceProviderAccounts } from '@openchamber/sdk';

import { LOCATION_PLUGINS_NOT_READY, waitForPluginList } from '../opencode/location-plugins.js';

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

  const activate = async (
    { providerId, accountId, expectedActiveAccountId }: ServiceProviderAccountActivation,
    mayActivate: () => Promise<boolean>,
  ): Promise<ServiceProviderAccountActivationResult | 'missing' | 'refused'> => {
    const calledAt = Date.now();
    const lookup = connection();
    const provider = (await lookup.providers()).find(({ id }) => id === providerId);
    if (!provider) return 'missing';
    const accountWrites = getAccountWrites();
    if (!accountWrites) throw new ProviderAccountsError('OpenChamber is still starting');
    return accountWrites.withAccountWrite(async () => {
      if (Date.now() - calledAt >= QUEUED_WRITE_GIVE_UP_MS) throw new ProviderAccountsError('Another account switch held the accounts too long');
      const { base, credential, check, signal } = connection();
      if (base !== lookup.base) throw new ProviderAccountsError('The selected OpenCode changed');
      check();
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

  return { list, activate };
};
