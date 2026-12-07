import { Icon } from '@/components/icon/Icon';
import { SettingsGroupTitle, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { useQrDataUrl } from '@/hooks/useQrDataUrl';
import { safetyLink } from '@/lib/account/safetyLink';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';

export function SafetyCodeSection({ code, accountId, root }: { code: string; accountId: string; root: string | null }) {
  const { t } = useI18n();
  const qr = useQrDataUrl(root ? safetyLink({ accountId, root }) : null);
  const copy = async () => {
    const result = await copyTextToClipboard(code);
    if (result.ok) toast.success(t('settings.account.storage.safetyCode.copied'));
    else toast.error(t('chat.sharePage.copyFailed'));
  };
  return (
    <div className="space-y-1">
      <SettingsGroupTitle>{t('settings.account.storage.safetyCode.title')}</SettingsGroupTitle>
      <div className="flex flex-wrap items-center gap-3">
        {qr ? <img src={qr} alt={t('settings.account.storage.safetyCode.qrAlt')} className="size-28 shrink-0 rounded-md bg-white p-1" /> : null}
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 typography-ui-label">
          <span dir="ltr" className="font-mono font-medium tracking-wide text-foreground">{code}</span>
          <Button type="button" size="xs" variant="ghost" className="shrink-0 pointer-coarse:size-9" aria-label={t('settings.account.storage.safetyCode.copy')} title={t('settings.account.storage.safetyCode.copy')} onClick={() => { void copy(); }}>
            <Icon name="file-copy" className="size-3.5" />
          </Button>
        </p>
      </div>
      <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.safetyCode.description')}</p>
    </div>
  );
}
