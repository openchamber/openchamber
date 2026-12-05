import React from 'react';

import { AccountKeysDialog } from '@/components/sections/account/AccountKeysDialog';
import { AccountMachines } from '@/components/sections/account/AccountMachines';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { useAccountStatusOnMount } from '@/hooks/useAccountOnOpen';
import { machineConnector } from '@/lib/account/machineConnector';
import { useI18n } from '@/lib/i18n';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

const SERVER_SURFACES = ['desktop', 'server'] as const;

export const AccountMachinesSection: React.FC = () => {
  const { t } = useI18n();
  useAccountStatusOnMount();
  const status = useOpenChamberAccountStore((state) => state.status);
  const connector = machineConnector();
  const accounts = status?.available ? status.accounts : [];
  return (
    <>
      {accounts.map((account) => (
        <SettingsSection
          key={account.id}
          title={accounts.length > 1 ? t('settings.account.section.machinesOf', { email: account.email }) : t('settings.account.section.machines')}
        >
          <AccountMachines accountId={account.id} siteUrl={account.siteUrl} connector={connector} surfaces={SERVER_SURFACES} />
        </SettingsSection>
      ))}
      {connector ? <AccountKeysDialog /> : null}
    </>
  );
};
