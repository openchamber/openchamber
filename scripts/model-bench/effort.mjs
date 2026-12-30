#!/usr/bin/env node
// Compares reasoning levels of one model on the same tasks.
//
//   node scripts/model-bench/effort.mjs <provider/model> --since <ISO time> [--judge <provider/model#variant>]
//
// Reads results.jsonl and, for the grades, judgments.jsonl of `bench.mjs judge`.
// Prints a Markdown table per task and per level, the runs a level lacks, then
// the pairwise ratios: the geometric mean over tasks of one level's median
// against another's, so a long task does not outweigh the short ones. The
// interval holds 95% of 4,000 ratios over resampled tasks and runs. The seed is
// fixed, so the same results always print the same numbers.

import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readMoment } from './grading.mjs';

const [model, ...rest] = process.argv.slice(2);
const option = (name) => { const index = rest.indexOf(name); return index === -1 ? undefined : rest[index + 1]; };
const since = readMoment(option('--since'));
if (!model || !since) {
  console.error('Usage: effort.mjs <provider/model> --since <ISO time> [--judge <provider/model#variant>]');
  process.exit(1);
}
const home = path.join(os.homedir(), '.config/openchamber/model-bench');
const readLines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);

// Tests bound to the shipped mechanism say nothing about an attempt: only the judge counts there.
const advisory = new Set(JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'tasks.json'), 'utf8')).filter((t) => t.testsAdvisory).map((t) => t.id));
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const judgeModel = option('--judge');
const grades = new Map(readLines(path.join(home, 'judgments.jsonl')).filter((g) => g.judge === judgeModel).map((g) => [g.run, g]));
const runs = readLines(path.join(home, 'results.jsonl'))
  .filter((r) => r.at >= since && r.model.startsWith(`${model}#`))
  .map((r) => ({
    task: r.task, taskLevel: r.level, review: r.type === 'review', effort: r.model.split('#')[1], stopped: r.stopReason, leaked: r.leaked,
    pass: advisory.has(r.task) ? null : r.hiddenTestsPass, minutes: r.minutes, steps: r.usage.steps,
    generated: r.usage.output, context: r.usage.input + r.usage.cacheRead + r.usage.cacheWrite,
    grade: grades.get(path.basename(r.out)),
  }))
  .filter((r) => !r.leaked);

const median = (values) => { const sorted = [...values].sort((a, b) => a - b); const middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const efforts = LEVELS.filter((level) => runs.some((r) => r.effort === level));
const tasks = [...new Set(runs.map((r) => r.task))];
const cell = (list, read) => (list.length ? read(list) : '-');
const passed = (list) => { const graded = list.filter((r) => r.pass !== null); return graded.length ? `${graded.filter((r) => r.pass).length}/${graded.length}` : '-'; };
const score = (list) => { const graded = list.filter((r) => r.grade); return graded.length ? mean(graded.map((r) => r.grade.total)).toFixed(1) : '-'; };
const accepted = (list) => { const graded = list.filter((r) => r.grade); return graded.length ? `${graded.filter((r) => ['merge', 'useful'].includes(r.grade.verdict)).length}/${graded.length}` : '-'; };
const thousands = (value) => `${(value / 1000).toFixed(1)}k`;
const table = (rows) => rows.map((row, index) => `| ${row.join(' | ')} |${index === 0 ? `\n|${row.map(() => '---').join('|')}|` : ''}`).join('\n');
const per = (name) => efforts.map((effort) => `${name} ${effort}`);

console.log(table([
  ['task', 'level', ...per('tests'), ...per('accepted'), ...per('score'), ...per('min'), ...per('out')],
  ...tasks.map((task) => {
    const of = (effort) => runs.filter((r) => r.task === task && r.effort === effort);
    return [task, runs.find((r) => r.task === task).taskLevel,
      ...efforts.map((e) => passed(of(e))), ...efforts.map((e) => accepted(of(e))), ...efforts.map((e) => score(of(e))),
      ...efforts.map((e) => cell(of(e), (list) => median(list.map((r) => r.minutes)).toFixed(1))),
      ...efforts.map((e) => cell(of(e), (list) => thousands(median(list.map((r) => r.generated)))))];
  }),
]));

console.log(`\n${table([
  ['effort', 'runs', 'tests pass', 'accepted', 'mean score, code', 'mean score, review', 'minutes in total', 'output tokens in total', 'context tokens in total', 'steps in total', 'stopped'],
  ...efforts.map((effort) => {
    const list = runs.filter((r) => r.effort === effort);
    const total = (key) => list.reduce((sum, r) => sum + r[key], 0);
    return [effort, list.length, passed(list), accepted(list), score(list.filter((r) => !r.review)), score(list.filter((r) => r.review)),
      total('minutes').toFixed(0), thousands(total('generated')), `${(total('context') / 1e6).toFixed(1)}M`, total('steps'), list.filter((r) => r.stopped).length];
  }),
])}`);

const expected = Math.max(0, ...tasks.flatMap((task) => efforts.map((effort) => runs.filter((r) => r.task === task && r.effort === effort).length)));
const gaps = efforts.flatMap((effort) => tasks.flatMap((task) => {
  const list = runs.filter((r) => r.task === task && r.effort === effort);
  const ungraded = judgeModel ? list.filter((r) => !r.grade).length : 0;
  return [
    ...(list.length < expected ? [`${effort}: ${task} has ${list.length} of ${expected} runs`] : []),
    ...(ungraded ? [`${effort}: ${task} has ${ungraded} runs without a grade`] : []),
  ];
}));
console.log(`\n${gaps.length ? `Missing:\n${gaps.join('\n')}` : 'No runs or grades are missing.'}\n`);

const SAMPLES = 4000;
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
};
const compare = (effort, other, key) => {
  const shared = tasks.map((task) => [effort, other].map((level) => runs.filter((r) => r.task === task && r.effort === level).map((r) => r[key])))
    .filter(([a, b]) => a.length && b.length);
  if (!shared.length) return '-';
  const random = seeded(1);
  const resample = (list) => list.map(() => list[Math.floor(random() * list.length)]);
  const ratio = (pairs) => Math.exp(mean(pairs.map(([a, b]) => Math.log(median(a) / median(b)))));
  const ratios = Array.from({ length: SAMPLES }, () => ratio(resample(shared).map((pair) => pair.map(resample)))).sort((a, b) => a - b);
  const [low, high] = [ratios[SAMPLES * 0.025], ratios[SAMPLES * 0.975 - 1]];
  return `x${ratio(shared).toFixed(2)} (${low.toFixed(2)} to ${high.toFixed(2)})`;
};
console.log(table([
  ['ratio, 95% interval', 'time', 'output tokens', 'context tokens', 'steps'],
  ...efforts.flatMap((effort, index) => efforts.slice(index + 1).map((other) => [`${effort} against ${other}`, ...['minutes', 'generated', 'context', 'steps'].map((key) => compare(effort, other, key))])),
  ...efforts.flatMap((effort, index) => efforts.slice(index + 1).map((other) => [`${other} against ${effort}`, ...['minutes', 'generated', 'context', 'steps'].map((key) => compare(other, effort, key))])),
]));
