import { spawn } from 'bun';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { brief, differences, type Diff } from '../compare.ts';
import type { Json } from '../model.ts';
import type { Asked, Record } from './play.ts';
import { chains } from './scenes.ts';

const askedSchema = z.object({ method: z.string(), target: z.string(), who: z.string(), status: z.number() }).loose();
const recordSchema = z.object({ step: z.string(), value: z.any(), asked: askedSchema.optional() }).loose();
const recordsSchema = z.array(recordSchema);
const BY_HAND = '## Sign-in with the real service';
const keptSchema = z.object({ chain: z.string(), step: z.string(), values: z.array(z.any()) }).loose();
const args = process.argv.slice(2);
const take = (name: string, other: string) => { const at = args.indexOf(name); return at < 0 ? other : args.splice(at, 2)[1] ?? ''; };
const only = take('--only', '.');
const pairs = take('--pairs', 'blood-blood,blood-old,old-blood').split(',').filter(Boolean);
const wanted = take('--chains', [...chains.keys()].join(',')).split(',');
const atOnce = Number(take('--at', '3'));
const folder = take('--out', '');
const golden = take('--against', '');
const again = take('--read', '');
const record = take('--record', '');
const replay = take('--replay', '');
const report = take('--report', '');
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
    const [pairName = ''] = job.pair.split('#');
    const child = spawn(['bash', path.join(import.meta.dir, '..', 'netns.sh'), process.execPath, path.join(import.meta.dir, 'play.ts'), job.chain, pairName, old, blood || '-', job.file, only], { stdout: 'inherit', stderr: 'inherit' });
    if (await child.exited !== 0) console.error(`${job.pair} ${job.chain} did not finish`);
  }
}));

const read = (folder: string, pair: string, chain: string): Record[] => {
  const file = path.join(folder, `${chain}.${pair}.json`);
  if (!existsSync(file)) return [];
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  recordsSchema.parse(raw);
  return raw;
};
let total = 0;
const hits: (Asked & { bad: boolean })[] = [];
type Kept = { chain: string; step: string; values: Json[] };
const kept = replay ? readFileSync(replay, 'utf8').split('\n').filter(Boolean).map((line): Kept => {
  const raw = JSON.parse(line);
  keptSchema.parse(raw);
  return raw;
}) : [];
const runs = (chain: string): Record[][] => {
  const list = kept.filter((item) => item.chain === chain && new RegExp(only).test(item.step.split(' | ')[0] ?? ''));
  return Array.from({ length: Math.max(0, ...list.map((item) => item.values.length)) }, (_, i) => list.map((item) => {
    const value = item.values[Math.min(i, item.values.length - 1)];
    if (value === undefined) throw new Error(`No recorded value in ${item.step}`);
    return { step: item.step, value };
  }));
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
    const olds = replay ? runs(chain) : ['old-old#1', 'old-old#2', 'old-old'].filter((name) => name !== pair).map((name) => read(golden || out, name, chain)).filter((list) => list.length > 0);
    const before = olds[0] ?? [];
    const now = read(out, pair, chain);
    steps += before.length;
    const names = (list: Record[]) => list.map((item) => item.step);
    const say = (line: string) => { count += 1; console.log(`${pair} | ${chain} | ${line}`); };
    for (const name of names(before).filter((item) => !names(now).includes(item))) say(`${name} | there | nothing`);
    for (const name of names(now).filter((item) => !olds.some((list) => names(list).includes(item)))) say(`${name} | nothing | there`);
    for (const other of now) {
      const found = olds.flatMap((list) => {
        const item = list.find((entry) => entry.step === other.step);
        if (!item) return [];
        const diffs: Diff[] = [];
        differences('', item.value, other.value, diffs);
        return [diffs];
      }).sort((a, b) => a.length - b.length)[0] ?? [];
      if (other.asked) hits.push({ ...other.asked, bad: found.length > 0 || !olds.some((list) => names(list).includes(other.step)) });
      for (const diff of found) say(`${other.step}${diff.name} | ${diff.old} | ${diff.now}`);
    }
  }
  total += count;
  console.log(`${pair}: ${steps} steps, ${count} differences`);
}
if (report) {
  const rows = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').map((line) => line.split('\t')).filter((row) => row[0]?.startsWith('14 '));
  const lines = rows.map(([, method = '', target = '']) => {
    const rule = new RegExp(`^${target.split('{}').map((part) => part.replaceAll(/[.*+?^$()|[\]\\]/g, '\\$&')).join('[^/]+')}$`);
    const own = hits.filter((hit) => hit.method === method && rule.test(hit.target));
    const statuses = [...new Set(own.map((hit) => hit.status))].sort((a, b) => a - b).map((status) => `${status} ×${own.filter((hit) => hit.status === status).length}`);
    return `| ${method} | \`${target}\` | ${own.length} | ${['owner', 'device', 'none'].filter((who) => own.some((hit) => hit.who === who)).join(', ') || '-'} | ${statuses.join(', ') || '-'} | ${own.length ? own.filter((hit) => hit.bad).length || 'none' : 'not compared'} |`;
  });
  const rules = [`# Account`, '', `${rows.length} addresses, ${hits.length} requests. Written by \`account/run.ts --report\`.`, '',
    'Besides the answers the scenes compare the files of both computers, the requests to the account service, what the', 'account holds after it is opened with the keys, and the events.', '',
    '| Method | Address | Requests | Asked by | Answers | Differences |', '|---|---|---|---|---|---|', ...lines, ''];
  const older = existsSync(report) ? readFileSync(report, 'utf8') : '';
  const at = older.indexOf(BY_HAND);
  writeFileSync(report, rules.join('\n') + (at < 0 ? '' : `\n${older.slice(at)}`));
}
if (!folder) rmSync(out, { recursive: true, force: true });
console.log(`${Math.round((performance.now() - began) / 1000)} s`);
process.exit(total > 0 ? 1 : 0);
