import { describe, expect, test } from 'bun:test';

import { reversalOf, shiftColumnChange, shiftRowChange, stepHistory, type TableChange, type TableEdit, type TableHistoryEntry } from './tableHistory';

const PRICES = 'item,price,stock\ntea,2.00,40\ncoffee,3.50,25\nwater,1.50,90\n';

// One edit, then a change on disk, then undo and redo, as the table runs them.
const undoAfterDiskChange = (edit: TableEdit, onDisk: (text: string) => string) => {
  const undo: TableHistoryEntry[] = [reversalOf(edit.change, PRICES, edit.text)];
  const redo: TableHistoryEntry[] = [];
  const disk = onDisk(edit.text);
  const undone = stepHistory(undo, disk, ',');
  if (undone) redo.push(undone.reversal);
  const redone = undone ? stepHistory(redo, undone.text, ',') : null;
  return { disk, undone: undone?.text, redone: redone?.text };
};

describe('stepHistory after a change on disk', () => {
  test('a deleted row comes back where it was, and the change on disk stays', () => {
    const result = undoAfterDiskChange(shiftRowChange(PRICES, ',', 2, -1), (text) => text.replace('water,1.50,90', 'water,1.50,75'));
    expect(result.undone).toBe(PRICES.replace('water,1.50,90', 'water,1.50,75'));
    expect(result.redone).toBe(result.disk);
  });

  test('an inserted row that someone filled in stays', () => {
    const result = undoAfterDiskChange(shiftRowChange(PRICES, ',', 2, 1), (text) => text.replace('\n,,\n', '\nmilk,1.10,5\n'));
    expect(result.undone).toBeUndefined();
  });

  test('a deleted column stays deleted after a change on disk, since its values could land on other rows', () => {
    const result = undoAfterDiskChange(shiftColumnChange(PRICES, ',', 1, -1), (text) => text.replace('tea,40\ncoffee,25', 'coffee,25\ntea,40'));
    expect(result.undone).toBeUndefined();
  });

  test('an edited cell is left alone when rows above it moved on disk', () => {
    const edit = { change: { kind: 'cells', cells: [{ record: 2, column: 1, expected: '3.50', value: '' }] } satisfies TableChange, text: PRICES.replace('coffee,3.50', 'coffee,') };
    const result = undoAfterDiskChange(edit, (text) => text.replace('tea,2.00,40\n', 'tea,2.00,40\nmilk,,7\n'));
    expect(result.undone).toBeUndefined();
  });

  test('an inserted column that someone filled in stays', () => {
    const result = undoAfterDiskChange(shiftColumnChange(PRICES, ',', 1, 1), (text) => text.replace('tea,,', 'tea,green,'));
    expect(result.undone).toBeUndefined();
  });

  test('a step with nothing left to undo is passed over for the one before it', () => {
    const first: TableChange = { kind: 'cells', cells: [{ record: 1, column: 1, expected: '2.00', value: '2.20' }] };
    const second: TableChange = { kind: 'cells', cells: [{ record: 3, column: 2, expected: '90', value: '80' }] };
    const afterFirst = PRICES.replace('tea,2.00', 'tea,2.20');
    const afterSecond = afterFirst.replace('water,1.50,90', 'water,1.50,80');
    const undo = [reversalOf(first, PRICES, afterFirst), reversalOf(second, afterFirst, afterSecond)];
    const disk = afterSecond.replace('water,1.50,80', 'water,1.50,75');
    expect(stepHistory(undo, disk, ',')?.text).toBe(disk.replace('tea,2.20', 'tea,2.00'));
    expect(undo).toEqual([]);
  });

  test('undoing a whole-row clear made in a sorted view brings back rows deleted on disk in file order', () => {
    const rows = [['tea', '2.00', '40'], ['coffee', '3.50', '25'], ['water', '1.50', '90']];
    // Sorted by price: water, tea, coffee.
    const cells = [3, 1, 2].flatMap((record) => rows[record - 1].map((expected, column) => ({ record, column, expected, value: '' })));
    const result = undoAfterDiskChange({ change: { kind: 'cells', cells }, text: 'item,price,stock\n,,\n,,\n,,\n' }, () => 'item,price,stock\n,,\n');
    expect(result.undone).toBe(PRICES);
    expect(result.redone).toBe(result.disk);
  });
});
