import { describe, expect, test } from 'bun:test';

import type { JsonNode } from './model';
import { readResult } from './resultModel';

const text = (value: string): JsonNode => ({ kind: 'scalar', text: value, tone: 'string' });
const record = (fields: Record<string, JsonNode>): JsonNode => ({ kind: 'record', entries: Object.entries(fields) });

describe('workflow result shapes', () => {
  test('an empty field makes no column, badge or tally, and a single repeated value no tally', () => {
    const rows = ['7931', '7663', '8008'].map((number) => record({ number: text(number), status: text('READY'), blocker: text('') }));
    const node = readResult({ kind: 'list', items: rows });
    if (node.kind !== 'table') throw new Error(`expected a table, got ${node.kind}`);
    expect(node.columns.map((column) => column.key)).toEqual(['number', 'status']);
    expect(node.tallies).toEqual([]);
    expect(node.rows.every((row) => row.detail === null)).toBe(true);
  });

  test('counts the script already returned beside the table are not counted again, and an empty list is a fact', () => {
    const items = ['partial', 'partial', 'done'].map((status, index) => record({ id: text(String(index)), status: text(status) }));
    const node = readResult(record({
      counts: record({ partial: { kind: 'scalar', text: '2', tone: 'number' }, done: { kind: 'scalar', text: '1', tone: 'number' } }),
      failed: { kind: 'list', items: [] },
      items: { kind: 'list', items },
    }));
    if (node.kind !== 'record') throw new Error(`expected a record, got ${node.kind}`);
    expect(node.facts.map(([key]) => key)).toEqual(['failed']);
    const table = node.sections.find(([key]) => key === 'items')?.[1];
    if (table?.kind !== 'table') throw new Error('expected the items table');
    expect(table.tallies).toEqual([]);
  });

  test('a count record that fits two label columns hides neither tally', () => {
    const rows = [['done', 'done'], ['done', 'done'], ['partial', 'partial']].map(([review, ci], index) => record({ id: text(String(index)), review: text(review ?? ''), ci: text(ci ?? '') }));
    const node = readResult(record({
      counts: record({ done: { kind: 'scalar', text: '2', tone: 'number' }, partial: { kind: 'scalar', text: '1', tone: 'number' } }),
      items: { kind: 'list', items: rows },
    }));
    if (node.kind !== 'record') throw new Error(`expected a record, got ${node.kind}`);
    const table = node.sections.find(([key]) => key === 'items')?.[1];
    if (table?.kind !== 'table') throw new Error('expected the items table');
    expect(new Set(table.tallies.map((tally) => tally.key))).toEqual(new Set(['review', 'ci']));
  });

  test('a label column with different values counts each', () => {
    const statuses = ['merged', 'merged', 'needs author'];
    const node = readResult({ kind: 'list', items: statuses.map((status, index) => record({ number: text(String(index)), status: text(status) })) });
    if (node.kind !== 'table') throw new Error(`expected a table, got ${node.kind}`);
    expect(node.tallies).toEqual([
      { key: 'status', value: 'merged', count: 2 },
      { key: 'status', value: 'needs author', count: 1 },
    ]);
  });
});
