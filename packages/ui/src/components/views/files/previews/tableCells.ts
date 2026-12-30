const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const PLAIN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const COMMA_GROUPS = /^[+-]?[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?:\.\d*)?(?:e[+-]?\d+)?$/i;
const POINT_GROUPS = /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+$/;
const DECIMAL_COMMA = /^[+-]?(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)?,\d+(?:e[+-]?\d+)?$/i;

const withoutPercent = (text: string): string => text.trim().replace(/%$/, '');
const fromCommaGroups = (text: string): number => Number(text.replace(/,/g, ''));
const fromDecimalComma = (text: string): number => Number(text.replace(/\./g, '').replace(',', '.'));

export const numericValue = (text: string, decimalComma = false): number | null => {
  const number = withoutPercent(text);
  if (decimalComma && (DECIMAL_COMMA.test(number) || POINT_GROUPS.test(number))) return fromDecimalComma(number);
  if (PLAIN.test(number)) return Number(number);
  if (COMMA_GROUPS.test(number)) return fromCommaGroups(number);
  return DECIMAL_COMMA.test(number) ? fromDecimalComma(number) : null;
};

const isDecimalCommaOnly = (number: string): boolean => DECIMAL_COMMA.test(number) && !COMMA_GROUPS.test(number);
const isDecimalPointOnly = (number: string): boolean => (
  number.includes('.') && (COMMA_GROUPS.test(number) || (PLAIN.test(number) && !POINT_GROUPS.test(number)))
);

export const decimalCommaColumns = (rows: string[][], pinnedRows = 0): ((column: number) => boolean) => {
  const known = new Map<number, boolean>();
  return (column) => {
    const cached = known.get(column);
    if (cached !== undefined) return cached;
    let hasDecimalComma = false;
    let hasDecimalPoint = false;
    for (let index = pinnedRows; index < rows.length && !hasDecimalPoint; index += 1) {
      const number = withoutPercent(rows[index][column] ?? '');
      hasDecimalComma ||= isDecimalCommaOnly(number);
      hasDecimalPoint = isDecimalPointOnly(number);
    }
    const decimalComma = hasDecimalComma && !hasDecimalPoint;
    known.set(column, decimalComma);
    return decimalComma;
  };
};

export type SortDirection = 'ascending' | 'descending';

export const sortedRowOrder = (rows: string[][], column: number, direction: SortDirection, pinnedRows: number): number[] => {
  const sign = direction === 'ascending' ? 1 : -1;
  const decimalComma = decimalCommaColumns(rows, pinnedRows)(column);
  const keyed = rows.map((row, index) => {
    const text = row[column] ?? '';
    return { index, text, number: numericValue(text, decimalComma), empty: text.trim() === '' };
  });
  const pinned = keyed.slice(0, pinnedRows);
  const rest = keyed.slice(pinnedRows).sort((left, right) => {
    if (left.empty !== right.empty) return left.empty ? 1 : -1;
    if (left.number !== null && right.number !== null) return (left.number - right.number) * sign;
    if (left.number !== null) return -sign;
    if (right.number !== null) return sign;
    return collator.compare(left.text, right.text) * sign;
  });
  return [...pinned, ...rest].map((entry) => entry.index);
};

type ColumnSlot = { column: number; span?: undefined } | { column: number; span: number };

export const columnSlots = (columnCount: number, drawn: number[]): ColumnSlot[] => {
  const slots: ColumnSlot[] = [];
  let next = 0;
  const gapUntil = (end: number) => {
    // external: https://html.spec.whatwg.org/multipage/tables.html#attr-tdth-colspan HTML caps colspan at 1,000, so long virtual gaps use several cells.
    while (next < end) {
      const span = Math.min(1_000, end - next);
      slots.push({ column: next, span });
      next += span;
    }
  };
  for (const column of drawn) {
    gapUntil(column);
    slots.push({ column });
    next = column + 1;
  }
  gapUntil(columnCount);
  return slots;
};

const LINK = /\b(?:https?:\/\/|mailto:|www\.)[^\s<>"']+/gi;

type CellPart = { text: string; href?: string };

const safeLink = (target: string): string | null => {
  const candidate = /^www\./i.test(target) ? `https://${target}` : target;
  return /^(?:https?:\/\/|mailto:)/i.test(candidate) ? candidate : null;
};

export const cellParts = (text: string, href?: string): CellPart[] => {
  const whole = href ? safeLink(href) : null;
  if (whole) return [{ text, href: whole }];
  const parts: CellPart[] = [];
  let position = 0;
  for (const match of text.matchAll(LINK)) {
    const address = match[0].replace(/[.,;:!?)\]]+$/, '');
    const start = match.index;
    if (start > position) parts.push({ text: text.slice(position, start) });
    parts.push({ text: address, href: safeLink(address) ?? undefined });
    position = start + address.length;
  }
  if (position < text.length) parts.push({ text: text.slice(position) });
  return parts;
};

const shortNumber = (value: number): string => String(Number(value.toPrecision(12)));

export const selectionSummary = (
  rows: string[][],
  usesDecimalComma: (column: number) => boolean = decimalCommaColumns(rows),
): { count: number; sum: string; average: string } | null => {
  let count = 0;
  const numbers: number[] = [];
  for (const row of rows) {
    row.forEach((value, column) => {
      if (value.trim() === '') return;
      count += 1;
      const number = numericValue(value, usesDecimalComma(column));
      if (number !== null) numbers.push(number);
    });
  }
  if (count === 0) return null;
  const sum = numbers.reduce((total, number) => total + number, 0);
  return {
    count,
    sum: numbers.length > 0 ? shortNumber(sum) : '',
    average: numbers.length > 0 ? shortNumber(sum / numbers.length) : '',
  };
};

export const fromTsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === '\t') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field !== '' || row.length > 0) rows.push([...row, field]);
  return rows;
};

const tsvField = (value: string): string => (/[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

export const toTsv = (rows: string[][]): string => rows.map((row) => row.map(tsvField).join('\t')).join('\n');
