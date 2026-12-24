import { expect, test } from 'bun:test';
import { Text } from '@codemirror/state';
import { changesToText } from './replaceText';

const textOf = (value: string) => Text.of(value.split('\n'));

test('turns the document into the new text, whatever the edit', () => {
  const cases: Array<[string, string]> = [
    ['', 'a\nb'], ['a\nb', ''], ['a', 'a\n'], ['a\n', 'a'], ['a\nb\nc\n', 'x\nb\ny\n'],
    ['a\nb\nc', 'a\nc'], ['a\nc', 'a\nb\nc\n'], ['same\n', 'same\n'], ['\n\n', '\n'],
    ['a\nb', 'b\na'], ['}\n}\n}', '}\nx\n}\n}\n}'], ['a\nb\nc\nd', 'c\nd\na\nb'], ['one\n\nthree', 'zero\none\n\nthree'],
  ];
  for (const [before, after] of cases) expect(changesToText(textOf(before), after).apply(textOf(before)).toString()).toBe(after);
});

test('Windows line breaks in the new text land as plain ones', () => {
  const cases: Array<[string, string, string]> = [
    ['a\nb\n', 'a\r\nb\r\n', 'a\nb\n'],
    ['one\ntwo', 'one\r\ntwo\r\nthree', 'one\ntwo\nthree'],
  ];
  for (const [before, after, shown] of cases) expect(changesToText(textOf(before), after).apply(textOf(before)).toString()).toBe(shown);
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

test('any two texts built from few repeated lines come out right', () => {
  let seed = 7;
  const random = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * limit);
  };
  const randomText = () => Array.from({ length: random(9) }, () => ['', '}', 'a', 'ab', 'b', 'c', 'd'][random(7)]).join('\n');
  for (let index = 0; index < 5000; index += 1) {
    const before = randomText();
    const after = randomText();
    expect(changesToText(textOf(before), after).apply(textOf(before)).toString()).toBe(after);
  }
});

test('a large file rewritten from top to bottom does not freeze the editor', () => {
  const lines = (key: string) => Array.from({ length: 40_000 }, (_, index) => `${key}${index}\n},`).join('\n');
  const before = textOf(lines('old'));
  expect(changesToText(before, lines('new')).apply(before).toString()).toBe(lines('new'));
});
