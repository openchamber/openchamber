import { describe, expect, test } from 'bun:test';
import { EditorState, RangeSet } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { GitBlameResult } from '@/lib/gitBlameApi';
import { blameOfLine, lineBlame, setLineBlame } from './lineBlame';

const ada = { hash: 'a'.repeat(40), author: 'Ada', authorTime: 1, summary: 'first' };
const bob = { hash: 'b'.repeat(40), author: 'Bob', authorTime: 2, summary: 'second' };
const blame: GitBlameResult = { kind: 'blame', commits: [ada, bob], lines: [0, 1, 0], text: 'one\ntwo\nthree\n' };
const baseline = 'one\ntwo\nthree\n';

const extension = lineBlame(
  { uncommitted: 'Uncommitted changes', messageFailed: 'Failed', openCommit: 'Open commit', copySha: 'Copy SHA', formatDate: String },
  { openCommit: () => {}, copySha: () => {}, loadBody: async () => '' },
);

const authorsOf = (state: EditorState) => Array.from(
  { length: state.doc.lines - 1 },
  (_, index) => blameOfLine(state, index + 1)?.author ?? null,
);

describe('lineBlame', () => {
  test('lines edited before blame arrives read as uncommitted, the rest keep their commit', () => {
    const edited = EditorState.create({ doc: 'one\nTWO!\nthree\n', extensions: extension });
    const state = edited.update({ effects: setLineBlame.of({ blame, baseline }) }).state;

    expect(authorsOf(state)).toEqual(['Ada', null, 'Ada']);
  });

  test('typing marks only the edited line and inserted lines shift the others', () => {
    const loaded = EditorState.create({ doc: baseline, extensions: extension })
      .update({ effects: setLineBlame.of({ blame, baseline }) }).state;
    expect(authorsOf(loaded)).toEqual(['Ada', 'Bob', 'Ada']);

    const typed = loaded.update({ changes: { from: 0, insert: 'new\n' } }).state
      .update({ changes: { from: 'new\none\n'.length, insert: 'x' } }).state;

    expect(authorsOf(typed)).toEqual([null, 'Ada', null, 'Ada']);

    const split = loaded.update({ changes: { from: 'one'.length, insert: '\n' } }).state;
    expect(authorsOf(split)).toEqual(['Ada', null, 'Bob', 'Ada']);
  });

  test('a line put back to its committed text gets its commit back while other edits stay', () => {
    const edited = EditorState.create({ doc: baseline, extensions: extension })
      .update({ effects: setLineBlame.of({ blame, baseline }) }).state
      .update({ changes: { from: 0, insert: 'x' } }).state
      .update({ changes: { from: 'xone\n'.length, insert: 'y' } }).state;
    expect(authorsOf(edited)).toEqual([null, null, 'Ada']);

    const undone = edited.update({ changes: { from: 'xone\n'.length, to: 'xone\ny'.length } }).state;
    expect(authorsOf(undone)).toEqual([null, 'Bob', 'Ada']);

    const removed = undone.update({ changes: { from: 'xone\n'.length, to: 'xone\ntwo\n'.length } }).state;
    const putBack = removed.update({ changes: { from: 'xone\n'.length, insert: 'two\n' } }).state;
    expect(authorsOf(putBack)).toEqual([null, 'Bob', 'Ada']);
  });

  test('a CRLF file keeps its commits when nothing changed', () => {
    const crlf = 'one\r\ntwo\r\nthree\r\n';
    const state = EditorState.create({ doc: crlf, extensions: extension })
      .update({ effects: setLineBlame.of({ blame, baseline: crlf }) }).state;

    expect(authorsOf(state)).toEqual(['Ada', 'Bob', 'Ada']);
  });

  test('the empty line after the last newline gets no note', () => {
    const loaded = EditorState.create({ doc: baseline, extensions: extension })
      .update({ effects: setLineBlame.of({ blame, baseline }) }).state;
    const atEnd = loaded.update({ selection: { anchor: baseline.length } }).state;
    const onLast = loaded.update({ selection: { anchor: 'one\ntwo\nth'.length } }).state;

    const hasNote = (state: EditorState) => state.facet(EditorView.decorations).some((source) => source instanceof RangeSet && source.size > 0);
    expect(hasNote(atEnd)).toBe(false);
    expect(hasNote(onLast)).toBe(true);
  });

  test('a blame whose line count does not match the text shows nothing', () => {
    const state = EditorState.create({ doc: baseline, extensions: extension })
      .update({ effects: setLineBlame.of({ blame: { ...blame, lines: [0, 1] }, baseline }) }).state;

    expect(authorsOf(state)).toEqual([null, null, null]);
  });
});
