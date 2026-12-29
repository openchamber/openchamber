import React from 'react';

import { decimalCommaColumns, selectionSummary } from './tableCells';
import { chartProgram } from './tableChart';

type SelectedRange = { left: number; right: number };

export const useSelectionFigures = (
  rows: string[][],
  header: string[],
  pinnedRows: number,
  range: SelectedRange | null,
  rangeRows: string[][],
) => {
  const headings = pinnedRows > 0 ? rows[0] : header;
  const decimalCommaIn = React.useMemo(() => decimalCommaColumns(rows, pinnedRows), [rows, pinnedRows]);
  return React.useMemo(() => {
    if (!range) return { selection: null, selectionChart: null };
    const usesDecimalComma = (column: number) => decimalCommaIn(range.left + column);
    return {
      selection: selectionSummary(rangeRows, usesDecimalComma),
      selectionChart: chartProgram(rangeRows, headings.slice(range.left, range.right + 1), usesDecimalComma),
    };
  }, [headings, range, rangeRows, decimalCommaIn]);
};
