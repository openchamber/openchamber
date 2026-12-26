import type { ReactNode } from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IntegrationCatalogStatusTone } from '@/components/sections/integrations/IntegrationCatalogCard';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type CatalogCardStatus = { label: string; tone: IntegrationCatalogStatusTone };

export type CatalogOperation =
  | { id: string; kind: 'install'; componentKey: string | null }
  | { id: string; kind: 'uninstall' };

const catalogStatusTextClass = (tone: IntegrationCatalogStatusTone): string => {
  if (tone === 'success') return 'text-[var(--status-success)]';
  if (tone === 'warning') return 'text-[var(--status-warning)]';
  return 'text-muted-foreground';
};

export function CatalogStatus({ label, tone }: CatalogCardStatus): ReactNode {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground">
      <span className={cn('size-1.5 shrink-0 rounded-full bg-current', catalogStatusTextClass(tone))} aria-hidden />
      {label}
    </span>
  );
}

export function CatalogRowAction({ name, status, installed, operation, onInstall }: {
  name: string;
  status: CatalogCardStatus;
  installed: boolean;
  operation: CatalogOperation['kind'] | null;
  onInstall: () => void;
}): ReactNode {
  const { t } = useI18n();
  const isBusy = operation !== null;
  if (status.tone === 'warning' || (installed && status.tone === 'neutral')) {
    return (
      <span className="relative shrink-0 typography-micro" aria-busy={isBusy}>
        <span className={cn(isBusy && 'opacity-0')}><CatalogStatus label={status.label} tone={status.tone} /></span>
        {isBusy ? <Spinner className="absolute inset-0 m-auto size-4 text-muted-foreground" aria-hidden="true" /> : null}
      </span>
    );
  }
  if (!installed && operation !== 'uninstall') {
    return (
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0"
        disabled={isBusy}
        aria-busy={isBusy}
        aria-label={isBusy ? t('integrationsCatalog.action.installing') : t('integrationsCatalog.action.installNamed', { name })}
        title={t('integrationsCatalog.action.install')}
        onClick={(event) => {
          event.stopPropagation();
          onInstall();
        }}
      >
        {isBusy ? <Spinner className="size-5" /> : <Icon name="add" className="size-5" />}
      </Button>
    );
  }
  return (
    <span className="flex size-8 shrink-0 items-center justify-center" title={isBusy ? undefined : status.label} aria-busy={isBusy}>
      {isBusy
        ? <Spinner className="size-4 text-muted-foreground" aria-hidden="true" />
        : <Icon name="check" className="size-4 text-[var(--status-success)]" aria-label={status.label} />}
    </span>
  );
}
