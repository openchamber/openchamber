import React from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export const AgentConfigLoadFailed: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const { t } = useI18n();
  return (
    <div className="mb-4 flex items-center gap-3">
      <p className="typography-meta text-[var(--status-error)]">{t('settings.agents.page.state.loadFailed')}</p>
      <Button variant="outline" size="xs" onClick={onRetry}>
        {t('settings.agents.page.permissionsEditor.actions.retry')}
      </Button>
    </div>
  );
};
