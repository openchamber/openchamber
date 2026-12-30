import { history } from '@codemirror/commands';
import { ChangeSet, EditorSelection, StateField, Transaction, type EditorState, type Text } from '@codemirror/state';
import { changedLineBlocks } from './changedLines';

type Replacement = { from: number; to: number; insert: string };
const trimmed = (current: string, next: string, offset = 0): Replacement => {
  const shorter = Math.min(current.length, next.length);
  let start = 0;
  while (start < shorter && current.charCodeAt(start) === next.charCodeAt(start)) start += 1;
  let end = 0;
  while (end < shorter - start && current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)) end += 1;
  return { from: offset + start, to: offset + current.length - end, insert: next.slice(start, next.length - end) };
};

const lineReplacements = (current: string, next: string): Replacement[] => {
  const before = current.split('\n');
  const after = next.split('\n');
  const offsets = [0];
  for (const line of before) offsets.push(offsets[offsets.length - 1] + line.length + 1);
  return changedLineBlocks(before, after).map(({ beforeFrom, beforeTo, afterFrom, afterTo }) => {
    const removed = before.slice(beforeFrom, beforeTo).map((line) => `${line}\n`).join('');
    const added = after.slice(afterFrom, afterTo).map((line) => `${line}\n`).join('');
    const change = trimmed(removed, added, offsets[beforeFrom]);
    if (change.to <= current.length) return change;
    return { from: change.from - 1, to: change.to - 1, insert: change.insert && `\n${change.insert.slice(0, -1)}` };
  });
};

export const changesToText = (doc: Text, text: string): ChangeSet => {
  const current = doc.toString();
  const next = text.replace(/\r\n?/g, '\n');
  const replacements = lineReplacements(current, next);
  if (replacements.every(({ from }) => from >= 0)) {
    const byLine = ChangeSet.of(replacements, doc.length);
    if (byLine.apply(doc).toString() === next) return byLine;
  }
  return ChangeSet.of(trimmed(current, next), doc.length);
};

export const selectionAfter = (state: EditorState, changes: ChangeSet): EditorSelection | undefined => {
  let moved = false;
  const ranges = state.selection.ranges.map((range) => {
    const mapped = range.map(changes);
    if (range.empty && state.doc.lineAt(range.head).from === range.head) {
      const head = changes.mapPos(range.head, 1);
      if (head === mapped.head) return mapped;
      moved = true;
      return EditorSelection.cursor(head);
    }
    if (mapped.from <= mapped.to) return mapped;
    moved = true;
    return EditorSelection.cursor(mapped.from);
  });
  return moved ? EditorSelection.create(ranges, state.selection.mainIndex) : undefined;
};

const ownEdits = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(range, tr) {
    if (!tr.docChanged) return range;
    const mapped = range && { from: tr.changes.mapPos(range.from, -1), to: tr.changes.mapPos(range.to, 1) };
    if (tr.annotation(Transaction.addToHistory) === false) return mapped;
    let next = mapped;
    tr.changes.iterChangedRanges((_fromA, _toA, from, to) => {
      next = next ? { from: Math.min(next.from, from), to: Math.max(next.to, to) } : { from, to };
    });
    return next;
  },
});

export const undoHistory = () => [history(), ownEdits];

export const touchesOwnEdits = (state: EditorState, changes: ChangeSet): boolean => {
  const range = state.field(ownEdits, false);
  if (!range) return false;
  return changes.touchesRange(range.from, range.to) !== false;
};
