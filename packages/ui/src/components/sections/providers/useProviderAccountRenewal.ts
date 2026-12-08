import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import {
  renewProviderAccount,
  type AccountRenewState,
  type CredentialConnection,
} from './providerAuth';

export function useProviderAccountRenewal(options: {
  providerId: string;
  refreshIntegrations: () => void;
  refreshProviderSources: () => void;
}) {
  const { t } = useI18n();
  const { providerId, refreshIntegrations, refreshProviderSources } = options;
  const [accountBusyId, setAccountBusyId] = React.useState<string | null>(null);
  const [renewing, setRenewing] = React.useState<{ providerId: string; accountId: string } | null>(null);
  const [statesByProvider, setStatesByProvider] = React.useState<Record<string, Record<string, AccountRenewState>>>({});

  const renewingAccountId = renewing?.providerId === providerId ? renewing.accountId : null;
  const accountRenewStates = statesByProvider[providerId] ?? {};

  const runAccountAction = React.useCallback(async (
    account: CredentialConnection,
    action: () => Promise<void>,
    messages: { success?: string; failure: string },
  ) => {
    setAccountBusyId(account.id);
    try {
      await action();
      if (messages.success) toast.success(messages.success);
    } catch (error) {
      console.error('Provider account action failed:', error);
      toast.error(messages.failure);
    } finally {
      setAccountBusyId(null);
      refreshIntegrations();
    }
  }, [refreshIntegrations]);

  const handleActivateAccount = React.useCallback((account: CredentialConnection) => runAccountAction(
    account,
    async () => {
      await opencodeClient.getSdkClient().credential.activate({ credentialID: account.id });
    },
    {
      success: t('settings.providers.accounts.toast.switched', { account: account.label }),
      failure: t('settings.providers.accounts.toast.switchFailed'),
    },
  ), [runAccountAction, t]);

  const handleRenameAccount = React.useCallback((account: CredentialConnection, label: string) => runAccountAction(
    account,
    async () => {
      await opencodeClient.getSdkClient().credential.update({ credentialID: account.id, label });
    },
    { failure: t('settings.providers.accounts.toast.renameFailed') },
  ), [runAccountAction, t]);

  const handleRemoveAccount = React.useCallback((account: CredentialConnection) => runAccountAction(
    account,
    async () => {
      await opencodeClient.getSdkClient().credential.remove({ credentialID: account.id });
      refreshProviderSources();
    },
    {
      success: t('settings.providers.accounts.toast.removed'),
      failure: t('settings.providers.accounts.toast.removeFailed'),
    },
  ), [refreshProviderSources, runAccountAction, t]);

  const updateProviderStates = React.useCallback(
    (targetProviderId: string, updater: (prev: Record<string, AccountRenewState>) => Record<string, AccountRenewState>) => {
      setStatesByProvider((prev) => ({
        ...prev,
        [targetProviderId]: updater(prev[targetProviderId] ?? {}),
      }));
    },
    [],
  );

  const handleRenewAccount = React.useCallback(async (account: CredentialConnection) => {
    const targetProviderId = providerId;
    setRenewing({ providerId: targetProviderId, accountId: account.id });
    try {
      const result = await renewProviderAccount(account.id);
      if (result.status === 'renewed') {
        updateProviderStates(targetProviderId, (prev) => {
          const next = { ...prev };
          delete next[account.id];
          next[result.credentialID] = { status: 'renewed', expires: result.expires };
          return next;
        });
        refreshIntegrations();
      } else if (result.status === 'needs_signin') {
        updateProviderStates(targetProviderId, (prev) => ({
          ...prev,
          [account.id]: { status: 'needs_signin', methodID: result.methodID },
        }));
      } else if (result.status === 'unsupported') {
        updateProviderStates(targetProviderId, (prev) => ({
          ...prev,
          [account.id]: { status: 'unsupported', methodID: result.methodID },
        }));
      } else if (result.status === 'not_found') {
        updateProviderStates(targetProviderId, (prev) => {
          const next = { ...prev };
          delete next[account.id];
          return next;
        });
        refreshIntegrations();
      } else {
        updateProviderStates(targetProviderId, (prev) => ({
          ...prev,
          [account.id]: { status: 'failed' },
        }));
      }
    } catch (error) {
      console.error('Failed to renew provider account:', error);
      updateProviderStates(targetProviderId, (prev) => ({
        ...prev,
        [account.id]: { status: 'failed' },
      }));
    } finally {
      setRenewing((current) => (current?.accountId === account.id ? null : current));
    }
  }, [providerId, refreshIntegrations, updateProviderStates]);

  const handleReplacedAccount = React.useCallback(async (oldAccount: CredentialConnection, previousActiveId: string | null) => {
    const targetProviderId = providerId;
    const sdk = opencodeClient.getSdkClient();
    const wasActive = oldAccount.id === previousActiveId;
    try {
      await sdk.credential.remove({ credentialID: oldAccount.id });
    } catch (error) {
      console.error('Failed to remove replaced provider account:', error);
      toast.error(t('settings.providers.accounts.toast.removeFailed'));
    }
    if (!wasActive && previousActiveId && previousActiveId !== oldAccount.id) {
      try {
        await sdk.credential.activate({ credentialID: previousActiveId });
      } catch (error) {
        console.error('Failed to restore previously active provider account:', error);
      }
    }
    updateProviderStates(targetProviderId, (prev) => {
      const next = { ...prev };
      delete next[oldAccount.id];
      return next;
    });
    refreshProviderSources();
    refreshIntegrations();
  }, [providerId, refreshIntegrations, refreshProviderSources, t, updateProviderStates]);

  return {
    accountBusyId,
    renewingAccountId,
    accountRenewStates,
    handleActivateAccount,
    handleRenameAccount,
    handleRemoveAccount,
    handleRenewAccount,
    handleReplacedAccount,
  };
}
