import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ProgressGlyph } from '@/components/ui/progress-glyph';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useI18n } from '@/lib/i18n';
import { normalizeTerminalDirectory } from '@/lib/pathNormalization';
import { isActiveProjectActionTab, useTerminalStore } from '@/stores/useTerminalStore';
import { cn } from '@/lib/utils';
import { RowMarkTooltip } from './RowMarkTooltip';

const ActionPulse = () => {
  const animated = useSessionDisplayStore(state => state.animatedActivityIndicators);
  return animated ? <ProgressGlyph state="projectAction" className="size-3.5" /> : <Icon name="pulse" className="size-3.5" />;
};

export const DirectoryActionIndicator = ({ directory, className }: { directory: string; className?: string }) => {
  const { t } = useI18n();
  const key = normalizeTerminalDirectory(directory);
  const state = useTerminalStore(React.useCallback(store => store.sessions.get(key), [key]));
  const active = state?.tabs.some(isActiveProjectActionTab);
  if (!active) return null;
  const label = t('sessions.sidebar.projectAction.active');
  return <RowMarkTooltip label={label}>
    <span className={cn('inline-flex shrink-0 items-center text-status-info', className)} role="img" aria-label={label} data-action-directory={key}>
      <ActionPulse />
    </span>
  </RowMarkTooltip>;
};
