import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { useFileReveal } from '@/hooks/useFileReveal';
import { useI18n } from '@/lib/i18n';

export const ContextPanelRevealMenuItem = ({ filePath, directory }: { filePath: string; directory: string }) => {
  const { t } = useI18n();
  const { canReveal, revealLabelKey, handleRevealPath } = useFileReveal(directory);
  if (!canReveal) return null;
  return (
    <ContextMenuItem onClick={() => handleRevealPath(filePath)}>
      <Icon name="folder-received" className="me-2 size-4" /> {t(revealLabelKey)}
    </ContextMenuItem>
  );
};
