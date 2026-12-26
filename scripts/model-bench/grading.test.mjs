import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { missingArtifacts, readGrade, readMoment, writeJudgeFolder } from './grading.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const withRun = (type, files, check) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'model-bench-grading-'));
  try {
    const out = path.join(root, 'some-task__claude-agent_opus_low__2026-12-25T19-31-13-579Z');
    const dir = path.join(root, 'judge');
    mkdirSync(out);
    mkdirSync(dir);
    const record = { type, out, model: 'claude-agent/opus#low' };
    for (const [name, text] of Object.entries(files(out))) writeFileSync(path.join(out, name), text);
    check(record, dir);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
const leak = (out) => ` RUN  v5 /home/me/runs/${path.basename(out)}/packages/web\nclaude-agent/opus#low claude-agent_opus_low -runs-some-task--claude-agent-opus-low--x\n✓ 17 tests`;

test('a judge folder names neither the model nor its level', () => {
  const code = (out) => ({ 'prompt.txt': 'Fix it', 'reference.patch': '+fix', 'model.patch': leak(out), 'tests.txt': leak(out) });
  const review = (out) => ({ 'prompt.txt': 'Review it', 'reference.patch': '+fix', 'answer.txt': leak(out) });
  for (const [type, files, expected] of [
    ['server-logic', code, ['attempt.patch', 'judge.md', 'prompt.txt', 'reference.patch', 'tests.txt']],
    ['review', review, ['answer.txt', 'judge.md', 'prompt.txt', 'reference.patch']],
  ]) {
    withRun(type, files, (record, dir) => {
      writeJudgeFolder(record, dir, here);
      assert.deepEqual(readdirSync(dir).sort(), expected);
      const text = expected.filter((name) => name !== 'judge.md').map((name) => readFileSync(path.join(dir, name), 'utf8')).join('\n');
      assert.doesNotMatch(text, /opus|_low|-low|#low|2026-12-25T/);
      assert.match(text, /17 tests/);
    });
  }
});

test('a run without its tests or answer is named, not graded', () => {
  withRun('server-logic', () => ({ 'prompt.txt': '', 'reference.patch': '', 'model.patch': '' }), (record) => assert.deepEqual(missingArtifacts(record), ['tests.txt']));
  withRun('review', () => ({ 'prompt.txt': '', 'reference.patch': '' }), (record) => assert.deepEqual(missingArtifacts(record), ['answer.txt']));
});

test('a grade needs a numeric total and a verdict of its kind', () => {
  assert.equal(readGrade('Done. {"total":14,"verdict":"merge"}', 'ui-logic').total, 14);
  assert.equal(readGrade('{"total":"14","verdict":"merge"}', 'ui-logic'), null);
  assert.equal(readGrade('{"total":8,"verdict":"merge"}', 'review'), null);
  assert.equal(readGrade('{"total":8,"verdict":"useful"}', 'review').verdict, 'useful');
  assert.equal(readGrade('{"file":"a.ts"}', 'review'), null);
  assert.equal(readGrade('no grade {', 'review'), null);
});

test('a moment with an offset becomes the same moment in UTC', () => {
  assert.equal(readMoment('2026-12-25T21:35:00+02:00'), '2026-12-25T19:35:00.000Z');
  assert.equal(readMoment('yesterday'), null);
  assert.equal(readMoment(null), null);
});
