import { expect, test } from 'bun:test';
import { Text } from '@codemirror/state';
import { MAX_DIFFED_CHARS } from './gitChangeGutter';
import { changesToText } from './replaceText';

const textOf = (value: string) => Text.of(value.split('\n'));

test('turns the document into the new text, whatever the edit', () => {
  const cases: Array<[string, string]> = [
    ['', 'a\nb'], ['a\nb', ''], ['a', 'a\n'], ['a\n', 'a'], ['a\nb\nc\n', 'x\nb\ny\n'],
    ['a\nb\nc', 'a\nc'], ['a\nc', 'a\nb\nc\n'], ['same\n', 'same\n'], ['\n\n', '\n'],
    ['x'.repeat(MAX_DIFFED_CHARS + 1), `${'x'.repeat(MAX_DIFFED_CHARS)}y`],
  ];
  for (const [before, after] of cases) expect(changesToText(textOf(before), after).apply(textOf(before)).toString()).toBe(after);
});

test('leaves lines between two edits alone', () => {
  const before = 'one\ntwo\nthree\nfour\nfive\n';
  const changes = changesToText(textOf(before), 'ONE!\ntwo\nthree\nfour\nFIVE\n');
  const three = before.indexOf('three');
  expect(changes.touchesRange(three, three + 'three'.length)).toBe(false);
  expect(changes.mapPos(three)).toBe(three + 1);
});

test('text added below the last line does not touch that line', () => {
  const before = 'one\ntwo\nthree';
  const changes = changesToText(textOf(before), 'zero\none\ntwo!\nthree\nfour');
  expect(changes.apply(textOf(before)).toString()).toBe('zero\none\ntwo!\nthree\nfour');
  expect(changes.touchesRange(before.indexOf('three'), before.length - 1)).toBe(false);
});
