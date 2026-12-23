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
  return (
    <div className="oc-glass-popover oc-glass-floating relative flex items-end gap-2 rounded-3xl py-1 pe-1 ps-4 text-foreground">
      <FloatingFieldClose visible={hasText} onClose={onCancel} label={t('inlineComment.actions.cancel')} />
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

export function FloatingFieldClose({ visible = true, onClose, label }: {
  visible?: boolean;
  onClose: (event: React.MouseEvent) => void;
  label: string;
}) {
  const { isMobile } = useDeviceInfo();
  const [open, setOpen] = React.useState(false);
  if (!visible && open) setOpen(false);

  return (
    <Tooltip open={visible && open} onOpenChange={(next) => setOpen(visible && next)}>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClose}
          onPointerDown={keepPress}
          onTouchStart={keepPress}
          disabled={!visible}
          tabIndex={visible ? 0 : -1}
          aria-hidden={!visible}
          className={cn(
            'absolute z-10 flex text-muted-foreground transition-[opacity,transform,color] duration-150 hover:text-foreground',
            visible ? 'scale-100 opacity-100' : 'pointer-events-none scale-75 opacity-0',
            isMobile ? '-start-5 -top-5 size-9 items-end justify-end' : '-start-1 -top-1',
          )}
          aria-label={label}
        >
          <span className={cn('oc-glass-popover oc-glass-floating flex items-center justify-center rounded-full', isMobile ? 'size-6' : 'size-5')}>
            <Icon name="close" className={isMobile ? 'size-3.5' : 'size-3'} />
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>{label}</TooltipContent>
    </Tooltip>
  );
}
