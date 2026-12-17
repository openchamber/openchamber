import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { bringContextPanelBack, showContextPanelWindow } from '@/lib/contextWindow/owner';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const RailButton: React.FC<{ icon: IconName; label: string; pressed?: boolean; tooltipSide: 'left' | 'top'; onClick: () => void }> = ({ icon, label, pressed, tooltipSide, onClick }) => (
  <Tooltip delayDuration={150}>
    <TooltipTrigger asChild>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={cn(
          'flex h-7 w-7 items-center justify-center rounded-md transition-colors',
          pressed ? 'oc-selected text-interactive-selection-foreground' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <Icon name={icon} className="size-[1.0625rem]" />
      </button>
    </TooltipTrigger>
    <TooltipContent side={tooltipSide} sideOffset={8}>{label}</TooltipContent>
  </Tooltip>
);

export const DetachedPanelRail: React.FC<{ horizontal: boolean }> = ({ horizontal }) => {
  const { t } = useI18n();
  const tooltipSide = horizontal ? 'top' : 'left';
  return (
    <nav
      aria-label={t('contextRail.aria.rail')}
      data-theme-part="icon-rail"
      className={cn(
        'flex flex-shrink-0 items-center justify-between',
        horizontal ? 'h-11 w-full flex-row px-2' : 'h-full w-10 flex-col pe-1 pb-2 pt-2',
      )}
    >
      <RailButton icon="external-link" label={t('contextPanel.window.show')} pressed tooltipSide={tooltipSide} onClick={showContextPanelWindow} />
      <RailButton icon="picture-in-picture-2" label={t('contextPanel.window.returnHere')} tooltipSide={tooltipSide} onClick={bringContextPanelBack} />
    </nav>
  );
};
