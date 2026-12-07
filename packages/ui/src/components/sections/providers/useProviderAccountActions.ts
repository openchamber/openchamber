import { useState } from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { getIntegrationClient } from '@/lib/opencode/integration-catalog';
import type { CredentialConnection } from './providerAuth';

export function useProviderAccountActions(directory: string | null, refreshIntegrations: () => void, refreshSources: () => void) {
  const { t } = useI18n();
  const [accountBusyId, setAccountBusyId] = useState<string | null>(null);
  const run = async <Result,>(account: CredentialConnection, action: () => Promise<Result>, failure: string, success?: string) => {
    setAccountBusyId(account.id);
    try {
      await action();
      if (success) toast.success(success);
    } catch {
      toast.error(failure);
    } finally {
      setAccountBusyId(null);
      refreshIntegrations();
    }
  };
  return {
    accountBusyId,
    handleActivateAccount: (account: CredentialConnection) => run(account,
      () => getIntegrationClient(directory).credential.activate({ credentialID: account.id }),
      t('settings.providers.accounts.toast.switchFailed'),
      t('settings.providers.accounts.toast.switched', { account: account.label })),
    handleRenameAccount: (account: CredentialConnection, label: string) => run(account,
      () => getIntegrationClient(directory).credential.update({ credentialID: account.id, label }),
      t('settings.providers.accounts.toast.renameFailed')),
    handleRemoveAccount: (account: CredentialConnection) => run(account, async () => {
      await getIntegrationClient(directory).credential.remove({ credentialID: account.id });
      refreshSources();
    }, t('settings.providers.accounts.toast.removeFailed'), t('settings.providers.accounts.toast.removed')),
  };
}
