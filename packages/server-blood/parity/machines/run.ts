// Plays the same scenes on pairs of computers and compares what each pair did with the old pair.
//   unshare -rn sh -c 'ip link set lo up; bun machines/run.ts <old checkout> <blood binary> [pairs] [--only regexp] [--out file]'
// A pair is hub-machine: old-old is the measure and runs twice, blood-old and old-blood are the two directions.
import { writeFileSync } from 'node:fs';
import { brief, differences, type Diff } from '../compare.ts';
import type { Json } from '../model.ts';
import { hubIdentity, peerIdentity, startDoor, startRelay, startServer, stopAll } from './world.ts';
import { scenes } from './scenes.ts';
import { Play, type Record } from './play.ts';

const args = process.argv.slice(2);
const take = (name: string) => { const at = args.indexOf(name); return at < 0 ? '' : args.splice(at, 2)[1] ?? ''; };
const only = new RegExp(take('--only') || '.');
const out = take('--out');
const [old = '', blood = '', wanted = 'old-old,blood-old,old-blood,blood-blood'] = args;
if (!old || !blood) throw new Error('Usage: run.ts <old checkout> <blood binary> [pairs] [--only regexp] [--out file]');
const pairs = ['old-old', ...wanted.split(',')];
for (const pair of pairs) if (!/^(old|blood)-(old|blood)$/.test(pair)) throw new Error(`No such pair: ${pair}`);
type Kind = 'old' | 'blood';

const began = performance.now();
const results = new Map<string, Map<string, Record[]>>();
let failed = 0;
try {
  await Promise.all(pairs.map(async (pair, i) => {
    const [hubKind, peerKind] = pair.split('-') as [Kind, Kind];
    const found = new Map<string, Record[]>();
    results.set(`${i}:${pair}`, found);
    const relay = await startRelay();
    const options = { old, blood, extra: { OPENCHAMBER_RELAY_URL: relay.url } };
    const hub = await startServer(`${i}-hub`, hubKind, { ...options, identity: hubIdentity });
    const peer = await startServer(`${i}-peer`, peerKind, { ...options, identity: peerIdentity });
    const door = await startDoor(() => peer.port);
    for (const [name, scene] of Object.entries(scenes)) {
      if (!only.test(name)) continue;
      const play = new Play(hub, peer, door, relay);
      try { await scene(play); } catch (error) { play.records.push({ step: 'scene broke', value: String(error).slice(0, 300) }); if (i === 0) failed += 1; }
      await play.end();
      found.set(name, play.records);
    }
    door.stop();
    relay.stop();
  }));
} finally { await stopAll(); }

const measure = results.get('0:old-old') as Map<string, Record[]>;
const text = (list: Record[]) => list.map((item) => item.step);
let total = 0;
const lines: string[] = [];
for (const [pair, found] of results) {
  if (pair === '0:old-old') continue;
  let count = 0; let steps = 0;
  for (const [name, old] of measure) {
    const now = found.get(name) ?? [];
    steps += old.length;
    if (text(old).join('\n') !== text(now).join('\n')) { count += 1; lines.push(`${pair} | ${name} | other steps | ${brief(text(old).filter((item) => !text(now).includes(item)))} | ${brief(text(now).filter((item) => !text(old).includes(item)))}`); }
    for (const item of old) {
      const other = now.find((candidate) => candidate.step === item.step);
      if (!other) continue;
      const diffs: Diff[] = [];
      differences('', item.value as Json, other.value as Json, diffs);
      for (const diff of diffs) { count += 1; lines.push(`${pair} | ${name} | ${item.step}${diff.name} | ${diff.old} | ${diff.now}`); }
    }
  }
  total += count;
  console.log(`${pair}: ${steps} steps, ${count} differences`);
}
for (const line of lines) console.log(line);
if (out) writeFileSync(out, JSON.stringify(Object.fromEntries([...results].map(([pair, found]) => [pair, Object.fromEntries(found)])), null, 1));
console.log(`${measure.size} scenes, ${pairs.length} pairs, ${Math.round((performance.now() - began) / 1000)} s`);
process.exit(measure.size === 0 || failed > 0 ? 2 : total > 0 ? 1 : 0);
