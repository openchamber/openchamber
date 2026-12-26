import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { cn } from '@/lib/utils';
import { ROW_ACTION_CLASS } from './rowAction';

interface ChangesGroupHeaderProps {
  title: string;
  count: number;
  actionSymbol: '+' | '-';
  actionAllLabel: string;
  collapsed: boolean;
  isFirst: boolean;
  alwaysTree: boolean;
  nestedInRepositories: boolean;
  headerBackgroundClassName: string;
  rowPaddingClassName: string;
  onActionAll: (() => void) | null;
  onToggleCollapsed: () => void;
}

export const ChangesGroupHeader: React.FC<ChangesGroupHeaderProps> = ({
  title,
  count,
  actionSymbol,
  actionAllLabel,
  collapsed,
  isFirst,
  alwaysTree,
  nestedInRepositories,
  headerBackgroundClassName,
  rowPaddingClassName,
  onActionAll,
  onToggleCollapsed,
}) => {
  if (nestedInRepositories) {
    return (
      <div
        className={cn(
          'flex items-center gap-1.5 py-1 ps-4 pe-2',
          alwaysTree && 'sticky start-0 w-[100cqw]',
        )}
      >
        {onActionAll ? <ButtonTooltip sideOffset={8} label={actionAllLabel} className="shrink-0">
          <button
            type="button"
            onClick={onActionAll}
            className={cn(ROW_ACTION_CLASS, 'size-5')}
            aria-label={actionAllLabel}
          >
            <Icon name={actionSymbol === '+' ? 'add' : 'subtract'} className="size-3.5" />
          </button>
        </ButtonTooltip> : null}

        <button
          type="button"
          onClick={onToggleCollapsed}
          className="oc-control-focus flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-start text-muted-foreground outline-none transition-colors hover:text-foreground"
          aria-expanded={!collapsed}
        >
          <h3 className="truncate typography-micro font-medium">{title}</h3>
          <span className="typography-micro tabular-nums">{count}</span>
          <Icon
            name="arrow-down-s"
            className={cn(
              'size-3 shrink-0 transition-transform',
              collapsed && '-rotate-90 rtl:rotate-90',
            )}
          />
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'sticky top-0 z-10 flex items-center gap-2 py-2',
        alwaysTree && 'start-0 w-[100cqw]',
        headerBackgroundClassName,
        rowPaddingClassName,
        !isFirst && 'mt-1 border-t border-edge-muted',
      )}
    >
      {onActionAll ? <ButtonTooltip sideOffset={8} label={actionAllLabel} className="shrink-0">
        <button
          type="button"
          onClick={onActionAll}
          className={cn(
            ROW_ACTION_CLASS,
            alwaysTree ? 'size-6' : 'size-5 typography-micro font-semibold',
          )}
          aria-label={actionAllLabel}
        >
          {alwaysTree ? <Icon name={actionSymbol === '+' ? 'add' : 'subtract'} className="size-3.5" /> : actionSymbol}
        </button>
      </ButtonTooltip> : null}

      <button
        type="button"
        onClick={onToggleCollapsed}
        className="oc-control-focus group flex min-w-0 flex-1 items-center gap-2 rounded-sm text-start text-[var(--oc-text-intermediate)] outline-none transition-colors hover:text-foreground"
        aria-expanded={!collapsed}
      >
        <h3 className="truncate typography-ui-header font-medium">{title}</h3>
        <span className="typography-meta text-muted-foreground">{count}</span>
        <Icon
          name="arrow-down-s"
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-[rotate,color] group-hover:text-foreground',
            collapsed && '-rotate-90 rtl:rotate-90',
          )}
        />
      </button>
    </div>
  );
};
