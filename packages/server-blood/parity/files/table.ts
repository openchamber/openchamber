// One row per address of the group: how often the scenes asked it and what differed.
//   bun files/table.ts <result of old against old> <result of old against new> > reports/files.md
import { readFileSync } from 'node:fs';
import path from 'node:path';

type Result = { scenes: number; steps: number; found: { scene: string; step: number; what: string; where: string; old: string; now: string }[]; seen: { at: string; requests: number; answered: number; statuses: number[] }[] };
const [calmPath, foundPath] = process.argv.slice(2);
if (!calmPath || !foundPath) throw new Error('Usage: table.ts <old against old.json> <old against new.json>');
const [calm, result] = [calmPath, foundPath].map((file) => JSON.parse(readFileSync(file, 'utf8')) as Result) as [Result, Result];
const rows = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').map((line) => line.split('\t')).filter((line) => line[0] === '05 files, terminal and preview').map((line) => `${line[1]} ${line[2]}`);
// A plain name wins over a place for any name: /api/terminal/create is not /api/terminal/{}.
const shapes = rows.map((row) => ({ row, want: new RegExp(`^${row.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\}$/, '.+').replaceAll('{}', '[^/]+')}$`), loose: row.includes('{}') })).sort((a, b) => Number(a.loose) - Number(b.loose));
const place = (at: string) => shapes.find((item) => item.want.test(at.replace(/^(HEAD|OPTIONS) /, 'GET ')))?.row;
const sums = new Map(rows.map((row) => [row, { requests: 0, answered: 0, statuses: new Set<number>(), steps: new Set<string>() }]));
let elsewhere = 0;
for (const item of result.seen) {
  const sum = sums.get(place(item.at) ?? '');
  if (!sum) { elsewhere += item.requests; continue; }
  sum.requests += item.requests; sum.answered += item.answered;
  for (const status of item.statuses) sum.statuses.add(status);
}
let other = 0;
for (const item of result.found) {
  const sum = sums.get(place(item.what.split(' ').slice(0, 2).join(' ').split('?')[0] ?? '') ?? '');
  if (sum) sum.steps.add(`${item.scene} ${item.step}`); else other += 1;
}
console.log(`# files, terminal and preview: old server at ee5b826bb2 against Blood

${result.scenes} scenes, ${result.steps} steps. Old against old: ${calm.steps} steps, ${calm.found.length} differences. Old against new: ${result.found.length} differences${other ? `, ${other} of them on a socket or an event` : ''}. Another ${elsewhere} requests went to neighbouring addresses.

| Address | Result | Requests | Answered | Statuses of the old server |
|---|---|---|---|---|`);
for (const [row, sum] of sums) console.log(`| \`${row}\` | ${sum.requests === 0 ? 'not asked' : sum.steps.size ? `${sum.steps.size} requests differ` : 'same'} | ${sum.requests} | ${sum.answered} | ${[...sum.statuses].sort((a, b) => a - b).join(' ')} |`);
if (result.found.length) {
  console.log('\n## What differs\n');
  const told = new Set<string>();
  for (const item of result.found) {
    const line = `- \`${item.what.slice(0, 120).replaceAll('`', "'")}\`, ${item.where}: old \`${item.old.slice(0, 120).replaceAll('`', "'")}\`, new \`${item.now.slice(0, 120).replaceAll('`', "'")}\``;
    if (!told.has(line)) console.log(line);
    told.add(line);
  }
}
