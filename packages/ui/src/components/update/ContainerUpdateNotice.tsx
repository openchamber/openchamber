import type { UpdateInfo } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';

export function ContainerUpdateNotice({ info, version }: { info: UpdateInfo | null; version: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2 typography-meta">
      <p className="text-muted-foreground">{t('updateDialog.containerInstall', { version })}</p>
      {info?.requiredOpenCodeVersion && (
        <p className="text-[var(--status-warning)]">
          {t('updateDialog.openCodeTooOld', { version, required: info.requiredOpenCodeVersion, current: info.openCodeVersion || '' })}
        </p>
      )}
    </div>
  );
}
