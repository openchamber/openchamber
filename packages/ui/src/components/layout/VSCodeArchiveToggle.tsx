import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

export const VSCodeArchiveToggle: React.FC = () => {
  const { t } = useI18n();
  const showArchivedSessions = useSessionDisplayStore((state) => state.showArchivedSessions);
  const toggleArchivedSessions = useSessionDisplayStore((state) => state.toggleArchivedSessions);
  return (
    <button
      type="button"
      onClick={toggleArchivedSessions}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        showArchivedSessions ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
      )}
      aria-label={t('sessions.sidebar.header.displayMode.showArchived')}
      aria-pressed={showArchivedSessions}
      title={t('sessions.sidebar.header.displayMode.showArchived')}
    >
      <Icon name="archive-stack" className="h-5 w-5" />
    </button>
  );
};
