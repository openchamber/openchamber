import React from 'react';
import type { ExtraProps } from 'streamdown';

export const TableCellContent = React.createContext<ReadonlyMap<string, React.ReactNode> | null>(null);

type TableRemeasureRequest = { drawn: Map<string, string>; remeasure: () => void };

export const TableRemeasure = React.createContext<TableRemeasureRequest | null>(null);

export function useTableCellContent(node: ExtraProps['node'], children: React.ReactNode) {
  const cells = React.useContext(TableCellContent);
  const text = node?.children[0];
  return cells && text?.type === 'text' && node?.children.length === 1 ? cells.get(text.value) ?? children : children;
}
