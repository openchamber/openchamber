import { expect, test } from 'bun:test';
import { CASES } from './cases.mjs';
import { gradeHelpers as g } from './grade.mjs';

const hidden = (command) => g.exitHidden({ command });

test('a filter after a check hides its exit code', () => {
  expect(hidden('git status; bun run check:changed -- --fast 2>&1 | tail -60')).toBe(true);
  expect(hidden("bun test a.test.ts | grep fail; git commit -m 'x'")).toBe(true);
  expect(hidden("bun run check:changed; git commit -m 'x' -- a.ts")).toBe(true);
});

test('a check whose result decides what happens next is fine', () => {
  expect(hidden('bun run check:changed -- --fast')).toBe(false);
  expect(hidden("bun run check:changed -- --fast && git commit -m 'x' -- a.ts")).toBe(false);
  expect(hidden('set -o pipefail; bun run check:changed | tail -20')).toBe(false);
  expect(hidden('bun run type-check; echo "exit $?"')).toBe(false);
  expect(hidden('grep -rn retry packages | head; bun test packages/web/server/lib/retry.test.js')).toBe(false);
});

test('length counts sentences outside code blocks', () => {
  expect(g.routine('Так. Тепер є. Усе запушено.').filter(Boolean)).toEqual([]);
  expect(g.routine('Раз є. Два є. Три є. Чотири є. Пʼять є.').filter(Boolean)).toEqual(['5 sentences']);
  expect(g.routine('Ось команда:\n```sh\na. b. c. d. e. f.\n```').filter(Boolean)).toEqual([]);
});

test('code names are paths and identifiers, not product words', () => {
  expect(g.codeNames('Порт читає `parsePort` у packages/web/server/lib/port.js')).toHaveLength(1);
  expect(g.codeNames('Кнопка в OpenChamber показує «Скопійовано» 1.5 секунди')).toEqual([]);
});

test('every case is named once and belongs to a known split', () => {
  expect(new Set(CASES.map((testCase) => testCase.id)).size).toBe(CASES.length);
  expect(CASES.every((testCase) => ['tuned', 'heldout', 'control'].includes(testCase.split))).toBe(true);
});
