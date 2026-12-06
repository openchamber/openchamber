import { CopyCodeButton, SafetyCode } from '@/components/chat/sharePages/ContactChoice';
import { SettingsGroupTitle, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { useQrDataUrl } from '@/hooks/useQrDataUrl';
import { safetyLink } from '@/lib/account/safetyLink';
import { useI18n } from '@/lib/i18n';

export function SafetyCodeSection({ code, accountId, root }: { code: string; accountId: string; root: string | null }) {
  const { t } = useI18n();
  const qr = useQrDataUrl(root ? safetyLink({ accountId, root }) : null);
  return (
    <div className="space-y-1">
      <SettingsGroupTitle>{t('settings.account.storage.safetyCode.title')}</SettingsGroupTitle>
      <div className="flex flex-wrap items-center gap-3">
        {qr ? <img src={qr} alt={t('settings.account.storage.safetyCode.qrAlt')} className="size-28 shrink-0 rounded-md bg-white p-1" /> : null}
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 typography-ui-label">
          <SafetyCode code={code} />
          <CopyCodeButton code={code} />
        </p>
      </div>
      <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.safetyCode.description')}</p>
    </div>
  );
}
