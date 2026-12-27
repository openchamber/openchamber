import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const MAX_FILTER_VALUES = 500;

export const ColumnValueItems: React.FC<{
  rows: string[][];
  pinnedRows: number;
  column: number;
  hidden: ReadonlySet<string> | undefined;
  onToggle: (value: string) => void;
}> = ({ rows, pinnedRows, column, hidden, onToggle }) => {
  const { t } = useI18n();
  const values = React.useMemo(() => {
    const unique = new Set<string>();
    for (let index = pinnedRows; index < rows.length; index += 1) unique.add(rows[index]?.[column] ?? '');
    const collator = new Intl.Collator(undefined, { numeric: true });
    return Array.from(unique).sort(collator.compare).slice(0, MAX_FILTER_VALUES);
  }, [rows, pinnedRows, column]);
  return values.map((value) => (
    <ContextMenuItem key={value} role="menuitemcheckbox" aria-checked={!hidden?.has(value)} closeOnClick={false} onClick={() => onToggle(value)}>
      <span className="min-w-0 flex-1 truncate">{value || t('filesView.artifact.table.emptyValue')}</span>
      <Icon name="check" className={cn('size-3 shrink-0', hidden?.has(value) && 'invisible')} />
    </ContextMenuItem>
  ));
};
