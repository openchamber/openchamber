// Plays the same scenes on pairs of computers and compares what each pair did with the old pair.
//   bun account/run.ts <old checkout> <blood binary> [--pairs blood-blood,blood-old,old-blood] [--chains signin,keys] [--only regexp] [--out folder] [--at once]
// The old pair runs twice: what differs between its two runs is noise of the scenes, not of a server.
import { spawn } from 'bun';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brief, differences, type Diff } from '../compare.ts';
import type { Json } from '../model.ts';
import type { Record } from './play.ts';
import { chains } from './scenes.ts';

const args = process.argv.slice(2);
const take = (name: string, other: string) => { const at = args.indexOf(name); return at < 0 ? other : args.splice(at, 2)[1] ?? ''; };
const only = take('--only', '.');
const pairs = take('--pairs', 'blood-blood,blood-old,old-blood').split(',').filter(Boolean);
const wanted = take('--chains', Object.keys(chains).join(',')).split(',');
const atOnce = Number(take('--at', '3'));
const folder = take('--out', '');
const golden = take('--against', '');
// Compares what an earlier run left in --out.
const again = take('--read', '');
// What the old pair answered, kept for the daily check: each different answer of its runs once per step.
const record = take('--record', '');
const replay = take('--replay', '');
const [old = '', blood = ''] = args;
if (!old) throw new Error('Usage: run.ts <old checkout> <blood binary> [options]');
const out = folder || mkdtempSync(path.join(os.tmpdir(), 'parity-account-'));
mkdirSync(out, { recursive: true });

const began = performance.now();
const measure = golden || replay ? [] : ['old-old#1', 'old-old#2'];
const work = [...measure, ...pairs].flatMap((pair) => wanted.map((chain) => ({ pair, chain, file: path.join(out, `${chain}.${pair}.json`) })));
const queue = again ? [] : [...work];
await Promise.all(Array.from({ length: atOnce }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const child = spawn(['unshare', '-rn', 'sh', '-c', 'ip link set lo up; exec "$@"', 'sh', process.execPath, path.join(import.meta.dir, 'play.ts'), job.chain, job.pair.split('#')[0] as string, old, blood || '-', job.file, only], { stdout: 'inherit', stderr: 'inherit' });
    if (await child.exited !== 0) console.error(`${job.pair} ${job.chain} did not finish`);
  }
}));

const read = (folder: string, pair: string, chain: string): Record[] => { try { return JSON.parse(readFileSync(path.join(folder, `${chain}.${pair}.json`), 'utf8')) as Record[]; } catch { return []; } };
let total = 0;
type Kept = { chain: string; step: string; values: Json[] };
const kept = replay ? readFileSync(replay, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Kept) : [];
const runs = (chain: string): Record[][] => {
  const list = kept.filter((item) => item.chain === chain && new RegExp(only).test(item.step.split(' | ')[0] ?? ''));
  return Array.from({ length: Math.max(0, ...list.map((item) => item.values.length)) }, (_, i) => list.map((item) => ({ step: item.step, value: item.values[Math.min(i, item.values.length - 1)] as Json })));
};
if (record) {
  const lines: string[] = [];
  for (const chain of wanted) {
    const steps = new Map<string, Set<string>>();
    for (const list of ['old-old#1', 'old-old#2', 'old-old'].map((name) => read(out, name, chain))) for (const item of list) steps.set(item.step, (steps.get(item.step) ?? new Set()).add(JSON.stringify(item.value)));
    for (const [step, values] of steps) lines.push(`{"chain":${JSON.stringify(chain)},"step":${JSON.stringify(step)},"values":[${[...values].join(',')}]}`);
  }
  writeFileSync(record, `${lines.join('\n')}\n`);
}
for (const pair of [...(golden || replay ? [] : ['old-old#2']), ...pairs]) {
  let steps = 0; let count = 0;
  for (const chain of wanted) {
    // Old runs differ between themselves where a timer decides. A step is
    // compared with the old run it is closest to.
    const olds = replay ? runs(chain) : ['old-old#1', 'old-old#2', 'old-old'].filter((name) => name !== pair).map((name) => read(golden || out, name, chain)).filter((list) => list.length > 0);
    const before = olds[0] ?? [];
    const now = read(out, pair, chain);
    steps += before.length;
    const names = (list: Record[]) => list.map((item) => item.step);
    const say = (line: string) => { count += 1; console.log(`${pair} | ${chain} | ${line}`); };
    for (const name of names(before).filter((item) => !names(now).includes(item))) say(`${name} | there | nothing`);
    for (const name of names(now).filter((item) => !olds.some((list) => names(list).includes(item)))) say(`${name} | nothing | there`);
    for (const other of now) {
      const found = olds.map((list) => list.find((item) => item.step === other.step)).filter((item) => item !== undefined).map((item) => {
        const diffs: Diff[] = [];
        differences('', item.value as Json, other.value as Json, diffs);
        return diffs;
      }).sort((a, b) => a.length - b.length)[0] ?? [];
      for (const diff of found) say(`${other.step}${diff.name} | ${diff.old} | ${diff.now}`);
    }
  }
  total += count;
  console.log(`${pair}: ${steps} steps, ${count} differences`);
}
if (!folder) rmSync(out, { recursive: true, force: true });
console.log(`${Math.round((performance.now() - began) / 1000)} s`);
process.exit(total > 0 ? 1 : 0);
