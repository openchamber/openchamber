import { Button } from '@/components/ui/button';
import { DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import { accountDevicesUrl } from '@/lib/account/accountDevicesUrl';
import { useI18n } from '@/lib/i18n';
import { openExternalUrl } from '@/lib/url';

export type MachineAccount = { siteUrl: string; hasKeys: boolean };

// `undefined` with `pending` means the account lists are still loading: the line keeps its height so the card does not grow once they arrive.
export function MachineAccountNotice({ account, pending = false, onSetUp }: { account?: MachineAccount | null; pending?: boolean; onSetUp?: () => void }) {
  const { t } = useI18n();
  const lineClassName = 'flex min-h-7 flex-wrap items-center justify-between gap-x-2 typography-meta text-muted-foreground';
  if (account === undefined) return pending ? <div aria-hidden className={lineClassName} /> : null;
  if (account) return <div className={lineClassName}>{t('settings.machines.account.inAccount')}</div>;
  return (
    <div className={lineClassName}>
      <span>{t('settings.machines.account.notInAccount')}</span>
      {onSetUp ? (
        <Button type="button" size="xs" variant="ghost" className="-me-1.5 !font-normal text-foreground" onClick={onSetUp}>
          {t('machineWork.account.menu')}
        </Button>
      ) : null}
    </div>
  );
}

export function MachineAccountMenuItems({ account }: { account?: MachineAccount | null }) {
  const { t } = useI18n();
  if (!account) return null;
  return (
    <>
      <DropdownMenuLabel className="typography-micro font-normal text-muted-foreground">
        {t('settings.machines.account.inAccount')}
        {account.hasKeys ? ` · ${t('settings.machines.account.hasKeys')}` : ''}
      </DropdownMenuLabel>
      <DropdownMenuItem onClick={() => void openExternalUrl(accountDevicesUrl(account.siteUrl), { system: true })}>
        {t('settings.machines.account.remove')}
      </DropdownMenuItem>
    </>
  );
}
