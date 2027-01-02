// What was asked against what was done: nothing lost, nothing twice.   bun audit.ts
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type Any, check, note, root, written } from './kit.ts';

const rows = (name: string): Any[] => { const at = path.join(root, name); return existsSync(at) ? readFileSync(at, 'utf8').split('\n').filter(Boolean).map((one) => JSON.parse(one)) : []; };
const faults = rows('faults.jsonl'), asked = rows('expected.jsonl'), times = new Map<string, number>();
for (const word of written()) times.set(word, (times.get(word) ?? 0) + 1);
const near = (at: number, before = 120_000) => faults.find((one) => at > one.from - before && at < one.to)?.name;
const twice = [...times].filter(([, n]) => n > 1);
check(!twice.length, 'nothing was done twice', { twice: twice.slice(0, 20) });
const missing = asked.filter((one) => one.sent && !times.has(one.word)), alone = missing.filter((one) => !near(one.at));
check(!alone.length, 'nothing was lost outside of trouble', { alone: alone.slice(0, 20) });
const kinds: Record<string, [number, number]> = {};
for (const one of asked) { const row = kinds[one.kind] ??= [0, 0]; row[0] += 1; if (times.has(one.word)) row[1] += 1; }
note('work', { asked: asked.length, done: asked.filter((one) => times.has(one.word)).length, kinds, unsentButDone: asked.filter((one) => !one.sent && times.has(one.word)).length, missingInTrouble: missing.filter((one) => near(one.at)).map((one) => `${near(one.at)}: ${one.kind} ${one.word}`) });
// The schedule of every minute: each minute once.
const runs = existsSync(path.join(root, 'schedule.txt')) ? readFileSync(path.join(root, 'schedule.txt'), 'utf8').split('\n').filter(Boolean).map((one) => Number(one.slice(9))) : [];
const minutes = new Map<number, number>(); for (const one of runs) { const m = Math.floor(one / 60); minutes.set(m, (minutes.get(m) ?? 0) + 1); }
const keys = [...minutes.keys()].sort((a, b) => a - b), gaps: string[] = [];
for (let m = keys[0] ?? 0; m < (keys.at(-1) ?? 0); m += 1) if (!minutes.has(m)) gaps.push(`${new Date(m * 60_000).toISOString().slice(11, 16)} ${near(m * 60_000, 60_000) ?? ''}`);
check(![...minutes.values()].some((n) => n > 1), 'the schedule ran once a minute', { twice: [...minutes].filter(([, n]) => n > 1).map(([m]) => new Date(m * 60_000).toISOString().slice(11, 16)) });
note('schedule', { runs: runs.length, gaps });
process.exit(0);
