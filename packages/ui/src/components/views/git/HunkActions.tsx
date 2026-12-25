import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type HunkDiffAction = 'stage' | 'unstage' | 'discard';

export type HunkBusyState = {
  index: number;
  action: HunkDiffAction;
} | null;

interface HunkActionsProps {
  index: number;
  revealed: boolean;
  staged: boolean;
  busyHunk: HunkBusyState;
  disabled: boolean;
  onAction: (hunkIndex: number, action: HunkDiffAction) => void;
}

export const HunkActions = React.memo<HunkActionsProps>(function HunkActions({
  index, revealed, staged, busyHunk, disabled, onAction,
}) {
  const { t } = useI18n();
  const actions: HunkDiffAction[] = staged ? ['unstage'] : ['discard', 'stage'];
  return (
    <div className="pointer-events-none absolute inset-e-3 z-20" style={{ top: 'var(--oc-hunk-action-offset, 0.25rem)' }} data-hunk-actions={index}>
      <div className={cn(
        'pointer-events-auto transition-opacity',
        !(revealed || busyHunk?.index === index) && 'opacity-0 hover:opacity-100 has-[:focus-visible]:opacity-100 [@media(hover:none)]:opacity-100',
      )}>
      <div className="oc-surface-floating oc-glass-floating flex items-center gap-0.5 rounded-md p-0.5">
        {actions.map((action) => {
          const label = t(action === 'stage' ? 'diffView.hunk.stageTitle'
            : action === 'unstage' ? 'diffView.hunk.unstageTitle' : 'diffView.hunk.discardTitle', { index: index + 1 });
          const tooltip = t(action === 'stage' ? 'contextTooltips.diff.hunkStage'
            : action === 'unstage' ? 'contextTooltips.diff.hunkUnstage' : 'contextTooltips.diff.hunkDiscard');
          const busy = busyHunk?.index === index && busyHunk.action === action;
          return (
            <Tooltip key={action}>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    variant="ghost"
                    size="xs"
                    className={cn(
                      'w-6 px-0 has-[>svg]:px-0',
                      action === 'discard' && 'text-[var(--error-text)] hover:text-[var(--error-text)]',
                      action === 'stage' && 'text-[var(--status-success)] hover:text-[var(--status-success)]',
                    )}
                    disabled={disabled || busyHunk !== null}
                    aria-busy={busy}
                    aria-label={label}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onAction(index, action);
                    }}
                  >
                    <Icon name={busy ? 'loader-4' : action === 'stage' ? 'add' : 'arrow-go-back'}
                      className={cn('size-3.5', busy && 'animate-spin')} />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent sideOffset={6}>{tooltip}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      </div>
    </div>
  );
});
