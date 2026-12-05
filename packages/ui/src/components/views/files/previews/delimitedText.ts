// external: https://www.rfc-editor.org/rfc/rfc4180#section-2 Quoted fields accept delimiters, newlines and doubled quotes.

import type { TableDelimiter } from './tableDelimiter';

export type { TableDelimiter };

type DelimitedTable = {
  header: string[];
  rows: string[][];
  totalRows: number;
  columnCount: number;
  dataColumnCount: number;
  truncated: boolean;
};

export const DEFAULT_TABLE_ROW_CAP = 100_000;

export const parseDelimitedText = (
  content: string,
  delimiter: TableDelimiter,
  rowCap: number = DEFAULT_TABLE_ROW_CAP,
): DelimitedTable => {
  const records: string[][] = [];
  let totalRecords = 0;
  let dataColumnCount = 0;
  let field = '';
  let record: string[] = [];
  let quoted = false;
  let recordHasContent = false;

  const pushRecord = () => {
    record.push(field);
    field = '';
    const isBlank = record.length === 1 && record[0] === '' && !recordHasContent;
    if (!isBlank) {
      dataColumnCount = Math.max(dataColumnCount, record.length);
      if (totalRecords === 0 || records.length <= rowCap) {
        records.push(record);
      }
      totalRecords += 1;
    }
    record = [];
    recordHasContent = false;
  };

  const source = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      recordHasContent = true;
      continue;
    }
    if (char === delimiter) {
      record.push(field);
      field = '';
      recordHasContent = true;
      continue;
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      pushRecord();
      continue;
    }
    field += char;
  }
  if (field.length > 0 || record.length > 0 || quoted) pushRecord();

  const header = records[0] ?? [];
  const rows = records.slice(1);
  const columnCount = records.reduce((max, entry) => Math.max(max, entry.length), 0);
  const totalRows = Math.max(0, totalRecords - 1);
  return {
    header,
    rows,
    totalRows,
    columnCount,
    dataColumnCount,
    truncated: rows.length < totalRows,
  };
};

const fieldText = (value: string, delimiter: string): string => (
  value.includes(delimiter) || /["\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
);

type FieldSpan = { start: number; end: number };

const recordSpans = (content: string, delimiter: string): Array<{ start: number; end: number; fields: FieldSpan[] }> => {
  const records: Array<{ start: number; end: number; fields: FieldSpan[] }> = [];
  const first = content.charCodeAt(0) === 0xfeff ? 1 : 0;
  let start = first;
  let fieldStart = first;
  let fields: FieldSpan[] = [];
  let quoted = false;
  let hasContent = false;
  const close = (end: number, next: number) => {
    fields.push({ start: fieldStart, end });
    if (hasContent || fields.length > 1 || end > fieldStart) records.push({ start, end: next, fields });
    fields = [];
    start = next;
    fieldStart = next;
    hasContent = false;
  };
  for (let index = first; index < content.length; index += 1) {
    const char = content[index];
    if (quoted) {
      if (char === '"') {
        if (content[index + 1] === '"') index += 1;
        else quoted = false;
      }
    } else if (char === '"') {
      quoted = true;
      hasContent = true;
    } else if (char === delimiter) {
      fields.push({ start: fieldStart, end: index });
      fieldStart = index + 1;
      hasContent = true;
    } else if (char === '\n' || char === '\r') {
      const next = char === '\r' && content[index + 1] === '\n' ? index + 2 : index + 1;
      close(index, next);
      index = next - 1;
    } else {
      hasContent = true;
    }
  }
  if (fieldStart < content.length || fields.length > 0) close(content.length, content.length);
  return records;
};

type CellValue = { record: number; column: number; value: string };

const appendRecords = (text: string, delimiter: string, count: number, cells: ReadonlyArray<CellValue>): string => {
  if (cells.length === 0) return text;
  const pieces = [text];
  let crlf = text.includes('\r\n');
  let last = text.at(-1);
  const push = (piece: string) => {
    crlf ||= piece.includes('\r\n') || (last === '\r' && piece.startsWith('\n'));
    last = piece.at(-1) ?? last;
    pieces.push(piece);
  };
  if (text.length > (text.charCodeAt(0) === 0xfeff ? 1 : 0) && !/[\r\n]$/.test(text)) push(crlf ? '\r\n' : '\n');
  let open: { record: number; column: number; text: string; ending: string } | undefined;
  for (const cell of cells) {
    const field = fieldText(cell.value, delimiter);
    if (open?.record === cell.record) {
      open.text += `${delimiter.repeat(cell.column - open.column)}${field}`;
      open.column = cell.column;
      continue;
    }
    if (open) push(`${open.text}${open.ending}`);
    open = undefined;
    const ending = crlf ? '\r\n' : '\n';
    push(`${delimiter}${ending}`.repeat(cell.record - count));
    count = cell.record;
    if (cell.column === 0 && field === '') {
      push(ending);
      continue;
    }
    count += 1;
    open = { record: cell.record, column: cell.column, text: `${delimiter.repeat(cell.column)}${field}`, ending };
  }
  if (open) push(`${open.text}${open.ending}`);
  return pieces.join('');
};

export const setDelimitedFields = (
  content: string,
  delimiter: TableDelimiter,
  cells: ReadonlyArray<CellValue>,
): string => {
  const records = recordSpans(content, delimiter);
  const inPlace: Array<FieldSpan & { text: string }> = [];
  const padded = new Map<number, number>();
  const outside: typeof cells[number][] = [];
  for (const cell of cells) {
    const fields = records[cell.record]?.fields;
    const field = fields?.[cell.column];
    if (!fields) {
      outside.push(cell);
      continue;
    }
    if (!field) {
      const { end } = fields[fields.length - 1];
      inPlace.push({ start: end, end, text: `${delimiter.repeat(cell.column - (padded.get(cell.record) ?? fields.length - 1))}${fieldText(cell.value, delimiter)}` });
      padded.set(cell.record, cell.column);
      continue;
    }
    const lone = fields.length === 1;
    inPlace.push({ ...field, text: cell.value === '' && lone ? '""' : fieldText(cell.value, delimiter) });
  }
  inPlace.sort((left, right) => left.start - right.start);
  const parts: string[] = [];
  let at = 0;
  for (const field of inPlace) {
    parts.push(content.slice(at, field.start), field.text);
    at = field.end;
  }
  parts.push(content.slice(at));
  return appendRecords(parts.join(''), delimiter, records.length, outside.sort((left, right) => left.record - right.record));
};

export const delimitedRecordText = (content: string, delimiter: TableDelimiter, record: number): string | undefined => {
  const fields = recordSpans(content, delimiter)[record]?.fields;
  return fields ? content.slice(fields[0].start, fields[fields.length - 1].end) : undefined;
};

export const insertDelimitedRecord = (content: string, delimiter: TableDelimiter, record: number, text: string): string => {
  const target = recordSpans(content, delimiter)[record];
  const ending = content.includes('\r\n') ? '\r\n' : '\n';
  if (target) return `${content.slice(0, target.start)}${text}${ending}${content.slice(target.start)}`;
  const separator = content === '' || /[\r\n]$/.test(content) ? '' : ending;
  return `${content}${separator}${text}${ending}`;
};

export const delimitedColumnTexts = (content: string, delimiter: TableDelimiter, column: number): Array<string | null> => (
  recordSpans(content, delimiter).map(({ fields }) => (fields[column] ? content.slice(fields[column].start, fields[column].end) : null))
);

export const shiftDelimitedRow = (content: string, delimiter: TableDelimiter, record: number, delta: 1 | -1): string => {
  const records = recordSpans(content, delimiter);
  const target = records[record];
  if (!target) return content;
  if (delta === -1) return `${content.slice(0, target.start)}${content.slice(target.end)}`;
  const ending = content.includes('\r\n') ? '\r\n' : '\n';
  const width = Math.max(1, ...records.map((entry) => entry.fields.length));
  return `${content.slice(0, target.start)}${width === 1 ? '""' : delimiter.repeat(width - 1)}${ending}${content.slice(target.start)}`;
};

export const shiftDelimitedColumn = (
  content: string,
  delimiter: TableDelimiter,
  column: number,
  delta: 1 | -1,
  texts?: ReadonlyArray<string | null>,
): string => {
  const records = recordSpans(content, delimiter);
  let result = content;
  for (let record = records.length - 1; record >= 0; record -= 1) {
    const { fields } = records[record];
    const field = fields[column];
    if (delta === 1) {
      const value = texts ? texts[record] : '';
      if (value === null || value === undefined) continue;
      const at = field ? field.start : fields[fields.length - 1].end;
      const text = field ? `${value}${delimiter}` : `${delimiter.repeat(column - fields.length + 1)}${value}`;
      result = `${result.slice(0, at)}${text}${result.slice(at)}`;
    } else if (field) {
      const isLast = column === fields.length - 1;
      const from = isLast && column > 0 ? fields[column - 1].end : field.start;
      const to = isLast ? field.end : fields[column + 1].start;
      result = `${result.slice(0, from)}${result.slice(to)}`;
    }
  }
  return result;
};
