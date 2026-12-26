// What bench.mjs and effort.mjs share about grading: which artifacts a judge
// gets, how they lose the model's name, and what counts as a grade.

import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const slugOf = (model) => model.replace(/[^a-z0-9.-]+/gi, '_');

/** An ISO time in UTC, the form results are stored in, or null. "+02:00" compares wrong as text. */
export const readMoment = (value) => {
  const moment = new Date(value ?? '');
  return Number.isNaN(moment.getTime()) ? null : moment.toISOString();
};

/** Test output prints its folder, which carries the run id, and the run id names the model and its level. */
export const anonymize = (text, { out, model }) => {
  const slug = slugOf(model);
  const names = [path.basename(out), model, slug, slug.replaceAll('_', '-')];
  return names.reduce((result, name) => result.replaceAll(name, 'attempt'), text);
};

const artifactsOf = (record) => (record.type === 'review'
  ? ['prompt.txt', 'reference.patch', 'answer.txt']
  : ['prompt.txt', 'reference.patch', 'model.patch', 'tests.txt']);

export const missingArtifacts = (record) => artifactsOf(record).filter((name) => !existsSync(path.join(record.out, name)));

export const writeJudgeFolder = (record, dir, instructions) => {
  for (const name of artifactsOf(record)) {
    const text = readFileSync(path.join(record.out, name), 'utf8');
    writeFileSync(path.join(dir, name === 'model.patch' ? 'attempt.patch' : name), anonymize(text, record));
  }
  copyFileSync(path.join(instructions, record.type === 'review' ? 'judge-review.md' : 'judge.md'), path.join(dir, 'judge.md'));
};

const VERDICTS = { code: ['merge', 'merge-after-small-fix', 'redo'], review: ['useful', 'partly', 'useless'] };

/** The grade in a judge's last message, or null when it has no numeric total or an unknown verdict. */
export const readGrade = (text, type) => {
  const match = /\{[\s\S]*\}/.exec(text);
  if (!match) return null;
  let grade;
  try { grade = JSON.parse(match[0]); } catch { return null; }
  const known = type === 'review' ? VERDICTS.review : VERDICTS.code;
  return Number.isFinite(grade.total) && known.includes(grade.verdict) ? grade : null;
};
