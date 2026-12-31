import React from 'react';

import { TableRemeasure } from '@/components/chat/markdown/TableCellContent';

export const useTableRemeasure = (key: string, drawn: string): void => {
  const table = React.useContext(TableRemeasure);
  React.useLayoutEffect(() => {
    if (!table) return;
    const before = table.drawn.get(key);
    table.drawn.set(key, drawn);
    if (before !== undefined && before !== drawn) table.remeasure();
  }, [drawn, key, table]);
};
