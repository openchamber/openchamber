import React from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { ResizableSidebarColumn } from '@/components/ui/ResizableSidebarColumn';
import { clampGitSidebarWidth, DEFAULT_GIT_SIDEBAR_WIDTH, useUIStore } from '@/stores/useUIStore';

const MIN_DIFF_WIDTH = 360;
const MIN_SIDEBAR_WIDTH = 200;

export const GitSidebarColumn: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => {
  const { t } = useI18n();
  const storedWidth = useUIStore((state) => state.gitSidebarWidth);
  const setStoredWidth = useUIStore((state) => state.setGitSidebarWidth);
  return (
    <ResizableSidebarColumn
      width={storedWidth}
      onWidthChange={setStoredWidth}
      clamp={clampGitSidebarWidth}
      defaultWidth={DEFAULT_GIT_SIDEBAR_WIDTH}
      minWidth={MIN_SIDEBAR_WIDTH}
      minContentWidth={MIN_DIFF_WIDTH}
      label={t('gitView.sidebar.resizeAria')}
      className={cn('border-e border-edge-muted', className)}
    >
      {children}
    </ResizableSidebarColumn>
  );
};
