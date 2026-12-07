import type { useMachineProviderLogo } from '@/hooks/useMachineProviderLogo';
import { useI18n } from '@/lib/i18n';
import { ProviderLogoImageControl } from './ProviderLogoImageControl';

export function MachineProviderLogoControl({ preview, exists, busy, failed, save }: ReturnType<typeof useMachineProviderLogo>) {
  const { t } = useI18n();
  return <>
    <ProviderLogoImageControl preview={preview ? <img src={preview} alt="" className="size-5 object-contain" /> : null} exists={exists} busy={busy} onPick={(file) => void save(file)} onRemove={() => void save()} />
    {failed && <p role="alert" className="typography-meta text-muted-foreground">{t('common.unavailable')}</p>}
  </>;
}
