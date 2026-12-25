import { ChangeSet, type Text } from '@codemirror/state';
import { computeGitHunks, MAX_DIFFED_CHARS } from './gitChangeGutter';

type Replacement = { from: number; to: number; insert: string };

const trimmed = (current: string, next: string, offset = 0): Replacement => {
  const shorter = Math.min(current.length, next.length);
  let start = 0;
  while (start < shorter && current.charCodeAt(start) === next.charCodeAt(start)) start += 1;
  let end = 0;
  while (end < shorter - start && current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)) end += 1;
  return { from: offset + start, to: offset + current.length - end, insert: next.slice(start, next.length - end) };
};

export const changesToText = (doc: Text, next: string): ChangeSet => {
  const current = doc.toString();
  if (Math.max(current.length, next.length) <= MAX_DIFFED_CHARS) {
    const replacements = computeGitHunks(`${next}\n`, `${current}\n`).map(({ from, to, original }) => {
      const change = trimmed(`${current}\n`.slice(from, to), original, from);
      if (change.to <= current.length) return change;
      return { from: change.from - 1, to: change.to - 1, insert: change.insert && `\n${change.insert.slice(0, -1)}` };
    });
    if (replacements.every(({ from }) => from >= 0)) {
      const byLine = ChangeSet.of(replacements, doc.length);
      if (byLine.apply(doc).toString() === next) return byLine;
    }
  }
  return ChangeSet.of(trimmed(current, next), doc.length);
};
