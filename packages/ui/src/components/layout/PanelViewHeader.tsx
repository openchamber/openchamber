import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useToolbarFit } from '@/components/views/useDiffToolbarFit';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const HEADER_FIT = {
  steps: ['data-workflows-header-compact', 'data-workflows-header-tight', 'data-workflows-header-narrow'],
} as const;

type View<Id extends string> = { id: Id; icon: IconName; labelKey: I18nKey; tooltipKey?: I18nKey };

export function PanelViewHeader<Id extends string>({ tabs, selected, onSelect, label, leading, showLabels = true, children }: {
  tabs: readonly View<Id>[];
  selected: Id;
  onSelect: (id: Id) => void;
  label: string;
  leading?: React.ReactNode;
  showLabels?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const headerRef = React.useRef<HTMLDivElement | null>(null);
  useToolbarFit(headerRef, HEADER_FIT);
  return (
    <div ref={headerRef} className={cn('workflows-header @container flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-hidden ps-1 pe-1', !leading && '-ms-1')}>
      {leading}
      <nav className={cn('flex shrink-0 items-center gap-1', leading && 'ms-1')} aria-label={label}>
        {tabs.map((entry) => (
          <Tooltip key={entry.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onSelect(entry.id)}
                aria-current={entry.id === selected ? 'page' : undefined}
                aria-label={t(entry.labelKey)}
                className={cn(
                  'flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 transition-colors',
                  entry.id === selected ? 'bg-interactive-selection text-interactive-selection-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon name={entry.icon} className="size-3.5 shrink-0" />
                {showLabels ? <span className="workflows-header__label whitespace-nowrap typography-meta">{t(entry.labelKey)}</span> : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>{t(entry.tooltipKey ?? entry.labelKey)}</TooltipContent>
          </Tooltip>
        ))}
      </nav>
      <div aria-hidden className="min-w-0 flex-1" />
      {children}
    </div>
  );
}
