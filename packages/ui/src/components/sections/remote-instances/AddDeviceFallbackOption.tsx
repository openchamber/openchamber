import { Checkbox } from '@/components/ui/checkbox';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type AddDeviceFallbackOptionProps = {
  transport: 'local' | 'lan' | 'relay';
  hasLanUrl: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

export const AddDeviceFallbackOption = ({ transport, hasLanUrl, checked, onChange }: AddDeviceFallbackOptionProps) => {
  const { t } = useI18n();
  if (transport === 'local' || (transport === 'relay' && !hasLanUrl)) return null;
  const label = transport === 'lan'
    ? t('settings.remoteInstances.clientAuth.addDevice.fallback.relay')
    : t('settings.remoteInstances.clientAuth.addDevice.fallback.preferLocal');
  return (
    <>
      <label className="flex w-fit cursor-pointer items-center gap-2 pt-1">
        <Checkbox checked={checked} onChange={onChange} ariaLabel={label} />
        <span className="typography-meta text-muted-foreground">{label}</span>
      </label>
      {transport === 'lan' ? (
        <p className={cn('typography-meta text-muted-foreground', checked && 'invisible')} aria-hidden={checked || undefined}>{t('settings.remoteInstances.clientAuth.addDevice.noNotificationsHint')}</p>
      ) : null}
    </>
  );
};
