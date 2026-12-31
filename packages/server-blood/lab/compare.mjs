// Compare two probe results: status, content type and the shape of JSON answers.
//   node compare.mjs <web.jsonl> <blood.jsonl> [table.tsv]
import { readFileSync, writeFileSync } from 'node:fs';

const load = (file) => new Map(readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  .map((row) => [`${row.method} ${row.path}`, row]));
const shape = (value) => {
  if (Array.isArray(value)) return value.length ? [shape(value[0])] : [];
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])]));
  return value === null ? 'null' : typeof value;
};
const summary = (row) => {
  try { return JSON.stringify(shape(JSON.parse(row.body))); } catch { return row.type; }
};
const [web, blood] = process.argv.slice(2, 4).map(load);
const rows = ['method\tpath\told\tblood\tresult'];
const counts = { same: 0, status: 0, shape: 0, absent: 0 };
for (const [name, a] of web) {
  const b = blood.get(name);
  if (!b) { counts.absent += 1; continue; }
  const result = a.status !== b.status ? 'status' : summary(a) !== summary(b) ? 'shape' : 'same';
  rows.push([a.method, a.path, a.status, b.status, result].join('\t'));
  if (a.status !== b.status) {
    counts.status += 1;
    console.log(`STATUS ${name}\n  web   ${a.status} ${a.body.slice(0, 160)}\n  blood ${b.status} ${b.body.slice(0, 160)}`);
  } else if (summary(a) !== summary(b)) {
    counts.shape += 1;
    console.log(`SHAPE  ${name} (${a.status})\n  web   ${summary(a).slice(0, 300)}\n  blood ${summary(b).slice(0, 300)}`);
  } else counts.same += 1;
}
if (process.argv[4]) writeFileSync(process.argv[4], `${rows.join('\n')}\n`);
console.log(counts);
process.exit(counts.status + counts.shape + counts.absent ? 1 : 0);
