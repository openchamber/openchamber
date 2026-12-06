import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';

const PRODUCT_NAME = 'OpenChamber';

export function OpenChamberBadge() {
  return <span className="shrink-0 rounded-md bg-[var(--interactive-hover)] px-1.5 typography-micro text-muted-foreground">{PRODUCT_NAME}</span>;
}

export function NotComparedBadge() {
  const { t } = useI18n();
  return (
    <span className="flex shrink-0 items-center gap-0.5 typography-micro text-muted-foreground" title={t('chat.sharePage.account.notComparedHint')}>
      <Icon name="shield" className="size-3" />
      {t('chat.sharePage.account.notCompared')}
    </span>
  );
}
