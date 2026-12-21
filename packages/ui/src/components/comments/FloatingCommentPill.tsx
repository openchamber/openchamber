import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const keepPress = (event: React.SyntheticEvent) => event.stopPropagation();

export function FloatingCommentPill({ hasText, onCancel, onSubmit, submitLabel, submitIcon, children }: {
  hasText: boolean;
  onCancel: (event: React.MouseEvent) => void;
  onSubmit: (event: React.MouseEvent) => void;
  submitLabel: string;
  submitIcon: IconName;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const [closeTooltipOpen, setCloseTooltipOpen] = React.useState(false);
  if (!hasText && closeTooltipOpen) setCloseTooltipOpen(false);

  return (
    <div className="oc-glass-popover oc-glass-floating relative flex items-end gap-2 rounded-3xl py-1 pe-1 ps-4 text-foreground">
      <Tooltip open={hasText && closeTooltipOpen} onOpenChange={(next) => setCloseTooltipOpen(hasText && next)}>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onCancel}
            onPointerDown={keepPress}
            onTouchStart={keepPress}
            disabled={!hasText}
            tabIndex={hasText ? 0 : -1}
            aria-hidden={!hasText}
            className={cn(
              'absolute z-10 flex text-muted-foreground transition-[opacity,transform,color] duration-150 hover:text-foreground',
              hasText ? 'scale-100 opacity-100' : 'pointer-events-none scale-75 opacity-0',
              isMobile ? '-start-5 -top-5 size-9 items-end justify-end' : '-start-1 -top-1',
            )}
            aria-label={t('inlineComment.actions.cancel')}
          >
            <span className={cn('oc-glass-popover oc-glass-floating flex items-center justify-center rounded-full', isMobile ? 'size-6' : 'size-5')}>
              <Icon name="close" className={isMobile ? 'size-3.5' : 'size-3'} />
            </span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{t('inlineComment.actions.cancel')}</TooltipContent>
      </Tooltip>
      {children}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onSubmit}
            onPointerDown={keepPress}
            onTouchStart={keepPress}
            disabled={!hasText}
            className={cn(
              'mb-0.5 flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-base)] text-[var(--primary-foreground)] transition-opacity duration-150 hover:opacity-90 disabled:opacity-40',
              isMobile ? 'h-9 w-9' : 'h-8 w-8',
            )}
            aria-label={submitLabel}
          >
            <Icon name={submitIcon} className="h-4 w-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{submitLabel}</TooltipContent>
      </Tooltip>
    </div>
  );
}
