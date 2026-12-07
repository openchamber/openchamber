import React from 'react';
import { Button } from '@/components/ui/button';
import { SettingsGroupTitle } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { BusyDots } from '@/components/ui/busy-dots';

export const DeviceFlowCode: React.FC<{
  title?: string;
  code: string;
  description: string;
  openLabel: string;
  onOpen: () => void;
  onCancel: () => void;
  disabled?: boolean;
}> = ({ title, code, description, openLabel, onOpen, onCancel, disabled = false }) => {
  const { t } = useI18n();
  return (
    <div className="oc-tile-inset space-y-3 rounded-md p-3">
      <div className="space-y-1">
        <SettingsGroupTitle>{title ?? t('settings.github.page.flow.title')}</SettingsGroupTitle>
        <p className="typography-meta text-muted-foreground">{description}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <code className="rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-1.5 font-mono text-xl tracking-widest text-foreground">
          {code}
        </code>
        <Button size="sm" onClick={onOpen}>{openLabel}</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="typography-micro text-muted-foreground">
          {t('settings.github.page.flow.waiting')}<BusyDots /> {t('settings.github.page.flow.autoRefresh')}
        </span>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onCancel}>
          {t('settings.common.actions.cancel')}
        </Button>
      </div>
    </div>
  );
};
