import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import { accountDevicesUrl } from '@/lib/account/accountDevicesUrl';
import { useI18n } from '@/lib/i18n';
import { openExternalUrl } from '@/lib/url';

export type MachineAccount = { siteUrl: string; hasKeys: boolean };

export function MachineAccountFacts({ account, onSetUp }: { account?: MachineAccount | null; onSetUp?: () => void }) {
  const { t } = useI18n();
  if (account === undefined) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 typography-meta text-muted-foreground">
      <span>{t(account ? 'settings.machines.account.inAccount' : 'settings.machines.account.notInAccount')}</span>
      {account?.hasKeys && <span>· {t('settings.machines.account.hasKeys')}</span>}
      {account ? (
        <SettingsInlineLink onClick={() => void openExternalUrl(accountDevicesUrl(account.siteUrl))}>
          {t('settings.machines.account.remove')}
        </SettingsInlineLink>
      ) : onSetUp && (
        <SettingsInlineLink onClick={onSetUp}>{t('machineWork.account.menu')}</SettingsInlineLink>
      )}
    </div>
  );
}
