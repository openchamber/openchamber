import type { JsonNode, WorkflowRunDetail } from './model';

export type ResultTone = 'neutral' | 'success' | 'warning' | 'error';

type JsonScalar = Extract<JsonNode, { kind: 'scalar' }>;
type JsonRecord = Extract<JsonNode, { kind: 'record' }>;

export type ResultScalar = { kind: 'scalar'; text: string; type: JsonScalar['tone'] };

export type ResultNode =
  | { kind: 'text'; text: string }
  | ResultScalar
  | { kind: 'empty'; list: boolean }
  | { kind: 'list'; items: ResultNode[] }
  | { kind: 'table'; columns: ResultColumn[]; rows: ResultRow[]; tallies: ResultTally[] }
  | { kind: 'record'; facts: [string, ResultScalar][]; sections: [string, ResultNode][] };

export type ResultColumn = { key: string; badges: boolean; numeric: boolean };
export type ResultRow = { cells: Record<string, ResultScalar | null>; detail: ResultNode | null };
export type ResultTally = { key: string; value: string; count: number };

const SHORT_TEXT = 80;
const MAX_COLUMNS = 5;
const BADGE_TEXT = 28;
const MAX_BADGE_VALUES = 6;

const scalarOf = (node: JsonScalar): ResultScalar => ({ kind: 'scalar', text: node.text, type: node.tone });

const isShortScalar = (node: JsonNode | undefined): boolean => (
  node === undefined || (node.kind === 'scalar' && (node.tone !== 'string' || (node.text.length <= SHORT_TEXT && !node.text.includes('\n'))))
);

const hasValue = (node: JsonNode | undefined): node is JsonScalar => (
  node?.kind === 'scalar' && node.tone !== 'null' && (node.tone !== 'string' || node.text.trim() !== '')
);

const isBlankScalar = (node: JsonNode): boolean => node.kind === 'scalar' && !hasValue(node);

const fieldsOf = (record: JsonRecord): Map<string, JsonNode> => new Map(record.entries);

const EMPTY_FACT: ResultScalar = { kind: 'scalar', text: '—', type: 'null' };

const countsOf = (node: ResultNode): Map<string, string> | null => {
  if (node.kind !== 'record' || node.sections.length > 0 || node.facts.length === 0) return null;
  if (!node.facts.every(([, value]) => value.type === 'number')) return null;
  return new Map(node.facts.map(([key, value]) => [key, value.text]));
};

const dropRepeatedTallies = (sections: [string, ResultNode][]): [string, ResultNode][] => {
  const counted = sections.flatMap(([, node]) => {
    const counts = countsOf(node);
    return counts ? [counts] : [];
  });
  if (counted.length === 0) return sections;
  const matches = (counts: Map<string, string>, tallies: ResultTally[]) => counts.size === tallies.length
    && tallies.every((tally) => counts.get(tally.value) === String(tally.count));
  return sections.map(([key, node]): [string, ResultNode] => {
    if (node.kind !== 'table' || node.tallies.length === 0) return [key, node];
    const byColumn = new Map<string, ResultTally[]>();
    for (const tally of node.tallies) byColumn.set(tally.key, [...(byColumn.get(tally.key) ?? []), tally]);
    const groups = [...byColumn.values()];
    const repeated = new Set(counted.flatMap((counts) => {
      const matching = groups.filter((group) => matches(counts, group));
      return matching.length === 1 ? matching : [];
    }));
    const kept = groups.filter((group) => !repeated.has(group)).flat();
    return [key, kept.length === node.tallies.length ? node : { ...node, tallies: kept }];
  });
};

const readRecord = (record: JsonRecord, skip: ReadonlySet<string> = new Set()): ResultNode => {
  const facts: [string, ResultScalar][] = [];
  const sections: [string, ResultNode][] = [];
  for (const [key, value] of record.entries) {
    if (skip.has(key) || isBlankScalar(value)) continue;
    if (value.kind === 'scalar' && isShortScalar(value)) facts.push([key, scalarOf(value)]);
    else {
      const node = readResult(value);
      if (node.kind === 'empty') facts.push([key, EMPTY_FACT]);
      else sections.push([key, node]);
    }
  }
  return { kind: 'record', facts, sections: dropRepeatedTallies(sections) };
};

const readColumn = (key: string, rows: Map<string, JsonNode>[]): ResultColumn => {
  const values = rows.flatMap((row) => {
    const value = row.get(key);
    return hasValue(value) ? [value] : [];
  });
  const strings = values.filter((value) => value.tone === 'string');
  const distinct = new Set(strings.map((value) => value.text));
  const badges = rows.length >= 2 && strings.length > 0 && strings.length === values.length
    && strings.every((value) => value.text.length <= BADGE_TEXT) && distinct.size <= MAX_BADGE_VALUES && distinct.size < strings.length;
  return { key, badges, numeric: values.length > 0 && values.every((value) => value.tone === 'number') };
};

const readTable = (records: JsonRecord[]): ResultNode => {
  const rows = records.map(fieldsOf);
  const keys: string[] = [];
  for (const record of records) for (const [key] of record.entries) if (!keys.includes(key)) keys.push(key);
  const columnKeys = keys
    .filter((key) => rows.every((row) => !hasValue(row.get(key)) || isShortScalar(row.get(key))) && rows.some((row) => hasValue(row.get(key))))
    .slice(0, MAX_COLUMNS);
  if (columnKeys.length === 0) return { kind: 'list', items: records.map((record) => readRecord(record)) };
  const shown = new Set(columnKeys);
  const columns = columnKeys.map((key) => readColumn(key, rows));
  const tallies: ResultTally[] = [];
  for (const column of columns.filter((entry) => entry.badges)) {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const value = row.get(column.key);
      if (hasValue(value) && value.tone === 'string') counts.set(value.text, (counts.get(value.text) ?? 0) + 1);
    }
    if (counts.size < 2) continue;
    for (const [value, count] of counts) tallies.push({ key: column.key, value, count });
  }
  return {
    kind: 'table',
    columns,
    tallies,
    rows: records.map((record, index) => {
      const row = rows[index] ?? new Map<string, JsonNode>();
      const cells: Record<string, ResultScalar | null> = {};
      for (const key of columnKeys) {
        const value = row.get(key);
        cells[key] = hasValue(value) ? scalarOf(value) : null;
      }
      return { cells, detail: record.entries.some(([key, value]) => !shown.has(key) && !isBlankScalar(value)) ? readRecord(record, shown) : null };
    }),
  };
};

export const readResult = (node: JsonNode): ResultNode => {
  if (node.kind === 'scalar') return node.tone === 'string' && !isShortScalar(node) ? { kind: 'text', text: node.text } : scalarOf(node);
  if (node.kind === 'list') {
    if (node.items.length === 0) return { kind: 'empty', list: true };
    const records = node.items.filter((item): item is JsonRecord => item.kind === 'record');
    if (records.length === node.items.length) return readTable(records);
    return { kind: 'list', items: node.items.map(readResult) };
  }
  if (node.entries.length === 0) return { kind: 'empty', list: false };
  return readRecord(node);
};

const SUCCESS = /^(merged|done|ok|pass|passed|fixed|approved|success|succeeded|completed|resolved|yes|true|green|accepted)$/i;
const ERROR = /^(fail|failed|failure|error|errored|rejected|broken|blocked|red|declined|no|false)$/i;
const WARNING = /^(needs[\s_-].*|warning|warn|pending|skipped|waiting|partial|todo|unknown|stale)$/i;

export const resultTone = (text: string): ResultTone => {
  const word = text.trim();
  if (SUCCESS.test(word)) return 'success';
  if (ERROR.test(word)) return 'error';
  if (WARNING.test(word)) return 'warning';
  return 'neutral';
};

export const RESULT_TEXT_FOLD = 600;

export const resultCopyText = (detail: WorkflowRunDetail | null): { text: string; json: boolean } | null => {
  const result = detail?.result;
  if (!result || (result.kind === 'json' && result.value === null) || (result.kind === 'text' && !result.text.trim())) return null;
  return result.kind === 'text' ? { text: result.text, json: false } : { text: JSON.stringify(result.value, null, 2), json: true };
};
