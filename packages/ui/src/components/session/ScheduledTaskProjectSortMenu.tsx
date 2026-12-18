import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Icon } from '@/components/icon/Icon';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { updateDesktopSettings } from '@/lib/persistence';
import { useSessionDisplayStore, type ProjectSortOrder } from '@/stores/useSessionDisplayStore';

const PROJECT_SORT_OPTIONS: ReadonlyArray<readonly [ProjectSortOrder, I18nKey]> = [
  ['manual', 'sessions.sidebar.header.projectSort.manual'],
  ['a-z', 'sessions.sidebar.header.projectSort.aToZ'],
  ['z-a', 'sessions.sidebar.header.projectSort.zToA'],
  ['date-added', 'sessions.sidebar.header.projectSort.dateAdded'],
  ['recent', 'sessions.sidebar.header.projectSort.recent'],
];

export function ScheduledTaskProjectSortMenu({ show, label, className }: { show: boolean; label?: string; className?: string }) {
  const { t } = useI18n();
  const projectSortOrder = useSessionDisplayStore((state) => state.projectSortOrder);
  const setProjectSortOrder = useSessionDisplayStore((state) => state.setProjectSortOrder);

  if (!show) {
    return label ? <span className="typography-meta text-muted-foreground">{label}</span> : null;
  }

  const currentLabelKey = PROJECT_SORT_OPTIONS.find(([order]) => order === projectSortOrder)?.[1]
    ?? 'sessions.sidebar.header.projectSort.manual';

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="text-muted-foreground hover:text-foreground"
          aria-label={t('sessions.sidebar.header.actions.sortProjects')}
          title={t('sessions.sidebar.header.actions.sortProjects')}
        >
          <Icon name="arrow-up-down" className="size-3.5" />
          <span className="truncate">{t(currentLabelKey)}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel>{t('sessions.sidebar.header.actions.sortProjects')}</DropdownMenuLabel>
        {PROJECT_SORT_OPTIONS.map(([order, labelKey]) => (
          <DropdownMenuItem
            key={order}
            onClick={() => {
              setProjectSortOrder(order);
              void updateDesktopSettings({ sidebarProjectSortOrder: order });
            }}
            className="justify-between gap-2"
          >
            <span>{t(labelKey)}</span>
            {projectSortOrder === order ? <Icon name="check" className="h-4 w-4 text-primary" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (!label) {
    return className ? <div className={className}>{menu}</div> : menu;
  }

  return (
    <div className="flex w-full items-center justify-between gap-2">
      <span className="typography-meta text-muted-foreground">{label}</span>
      {menu}
    </div>
  );
}
