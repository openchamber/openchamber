import {
  delimitedColumnTexts,
  delimitedRecordText,
  insertDelimitedRecord,
  parseDelimitedText,
  setDelimitedFields,
  shiftDelimitedColumn,
  shiftDelimitedRow,
  type TableDelimiter,
} from './delimitedText';

type CellChange = { record: number; column: number; expected: string; value: string };

export type TableChange =
  | { kind: 'cells'; cells: CellChange[] }
  | { kind: 'row'; record: number; insert: boolean; text: string }
  | { kind: 'column'; column: number; insert: boolean; texts: Array<string | null> };

export type TableEdit = { change: TableChange; text: string };

export type TableHistoryEntry = { change: TableChange; before: string; after: string };

const inverse = (change: TableChange): TableChange => {
  if (change.kind === 'cells') return { kind: 'cells', cells: change.cells.map((cell) => ({ ...cell, expected: cell.value, value: cell.expected })) };
  return { ...change, insert: !change.insert };
};

const sameTexts = (left: ReadonlyArray<string | null>, right: ReadonlyArray<string | null>) => (
  left.length === right.length && left.every((text, index) => text === right[index])
);

const rowOf = (table: ReturnType<typeof parseDelimitedText>, record: number): string[] => (record === 0 ? table.header : table.rows[record - 1]) ?? [];

const sameRowApartFrom = (left: string[], right: string[], columns: ReadonlySet<number>) => {
  for (let column = 0; column < Math.max(left.length, right.length); column += 1) {
    if (!columns.has(column) && (left[column] ?? '') !== (right[column] ?? '')) return false;
  }
  return true;
};

const applyUntouchedPart = (content: string, delimiter: TableDelimiter, entry: TableHistoryEntry): { text: string; change: TableChange } | null => {
  const { change } = entry;
  if (change.kind === 'cells') {
    const table = parseDelimitedText(content, delimiter);
    const expectedTable = parseDelimitedText(entry.before, delimiter);
    const changedColumns = new Map<number, Set<number>>();
    for (const cell of change.cells) changedColumns.set(cell.record, (changedColumns.get(cell.record) ?? new Set()).add(cell.column));
    const sameRow = new Map<number, boolean>();
    for (const [record, columns] of changedColumns) sameRow.set(record, sameRowApartFrom(rowOf(table, record), rowOf(expectedTable, record), columns));
    const cells = change.cells.filter((cell) => sameRow.get(cell.record) && (rowOf(table, cell.record)[cell.column] ?? '') === cell.expected);
    if (cells.length === 0) return null;
    return { text: setDelimitedFields(content, delimiter, cells), change: { kind: 'cells', cells } };
  }
  if (change.kind === 'row') {
    if (change.insert) return { text: insertDelimitedRecord(content, delimiter, change.record, change.text), change };
    if (delimitedRecordText(content, delimiter, change.record) !== change.text) return null;
    return { text: shiftDelimitedRow(content, delimiter, change.record, -1), change };
  }
  if (change.insert) {
    if (change.texts.some((text) => text !== null && text !== '')) return null;
    return { text: shiftDelimitedColumn(content, delimiter, change.column, 1, change.texts), change };
  }
  if (!sameTexts(delimitedColumnTexts(content, delimiter, change.column), change.texts)) return null;
  return { text: shiftDelimitedColumn(content, delimiter, change.column, -1), change };
};

export const reversalOf = (change: TableChange, before: string, after: string): TableHistoryEntry => ({ change: inverse(change), before: after, after: before });

export const stepHistory = (stack: TableHistoryEntry[], content: string, delimiter: TableDelimiter): { text: string; reversal: TableHistoryEntry } | null => {
  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    if (content === entry.before) return { text: entry.after, reversal: reversalOf(entry.change, entry.before, entry.after) };
    const applied = applyUntouchedPart(content, delimiter, entry);
    if (applied) return { text: applied.text, reversal: reversalOf(applied.change, content, applied.text) };
  }
  return null;
};

export const shiftRowChange = (content: string, delimiter: TableDelimiter, record: number, delta: 1 | -1): TableEdit => {
  const text = shiftDelimitedRow(content, delimiter, record, delta);
  const rowText = delimitedRecordText(delta === 1 ? text : content, delimiter, record) ?? '';
  return { change: { kind: 'row', record, insert: delta === 1, text: rowText }, text };
};

export const shiftColumnChange = (content: string, delimiter: TableDelimiter, column: number, delta: 1 | -1): TableEdit => {
  const text = shiftDelimitedColumn(content, delimiter, column, delta);
  const texts = delimitedColumnTexts(delta === 1 ? text : content, delimiter, column);
  return { change: { kind: 'column', column, insert: delta === 1, texts }, text };
};
