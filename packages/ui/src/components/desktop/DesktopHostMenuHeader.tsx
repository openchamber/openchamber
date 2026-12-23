import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface DesktopHostMenuHeaderProps {
  unlistedHost: string | null;
  probing: boolean;
  disabled: boolean;
  onRefresh: () => void;
}

export function DesktopHostMenuHeader({ unlistedHost, probing, disabled, onRefresh }: DesktopHostMenuHeaderProps) {
  const { t } = useI18n();
  return (
    <div className="flex shrink-0 items-center gap-3 ps-3.5 pe-2 pt-2 pb-1">
      <span className="typography-ui-label font-medium text-foreground">{t('mobile.menu.instances')}</span>
      {unlistedHost && (
        <span className="min-w-0 truncate typography-micro text-muted-foreground">
          {t('desktopHostSwitcher.header.currentColon')} <bdi>{unlistedHost}</bdi>
        </span>
      )}
      <button
        type="button"
        className={cn(
          'ms-auto inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors',
          'hover:text-foreground hover:bg-interactive-hover',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        )}
        onClick={onRefresh}
        disabled={disabled || probing}
        aria-label={t('desktopHostSwitcher.actions.refreshInstancesAria')}
      >
        <Icon name="refresh" className={cn('h-4 w-4', probing && 'animate-spin')} />
      </button>
    </div>
  );
}
