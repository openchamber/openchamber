// Plays the same scenes on pairs of computers and compares what each pair did with the old pair.
// --record writes down what the old pair did. --replay compares a pair of Blood servers with that, without the old server.
//   unshare -rn sh -c 'ip link set lo up; bun machines/run.ts <old checkout> <blood binary> [pairs] [--only regexp] [--out file]'
// A pair is hub-machine: old-old is the measure and runs twice, blood-old and old-blood are the two directions.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { brief, differences, type Diff } from '../compare.ts';
import type { Json } from '../model.ts';
import { hubIdentity, peerIdentity, startDoor, startRelay, startServer, stopAll } from './world.ts';
import { moveScenes } from './moves.ts';
import { agentScenes, steered } from './agents.ts';
import { leadScenes, steeredLead } from './leads.ts';
import { domainScenes } from './domain.ts';
import { scenes as allScenes } from './scenes.ts';
import { Play, type Record } from './play.ts';

const args = process.argv.slice(2);
const take = (name: string) => { const at = args.indexOf(name); return at < 0 ? '' : args.splice(at, 2)[1] ?? ''; };
const only = new RegExp(take('--only') || '.');
const out = take('--out');
const record = take('--record');
const replay = take('--replay');
const accepted = take('--accepted');
// Moves need a real OpenCode on both computers, so they are played apart.
const moves = args.includes('--moves');
if (moves) args.splice(args.indexOf('--moves'), 1);
// Agents of a workflow need chats that answer when the scene says so.
const agents = args.includes('--agents');
if (agents) args.splice(args.indexOf('--agents'), 1);
// A preview on a domain takes one fixed port of the computer, so those pairs follow each other.
const alone = args.includes('--domain');
if (alone) args.splice(args.indexOf('--domain'), 1);
// The same for agents of a lead. Here a server starts the stand-in itself and may be started again.
const leads = args.includes('--leads');
if (leads) args.splice(args.indexOf('--leads'), 1);
const scenes = leads ? leadScenes : agents ? agentScenes : moves ? moveScenes : alone ? domainScenes : allScenes;
const [old = '', blood = '', wanted = 'old-old,blood-old,old-blood,blood-blood'] = args;
if (!old || !blood) throw new Error('Usage: run.ts <old checkout> <blood binary> [pairs] [--only regexp] [--out file]');
const pairs = replay ? ['blood-blood'] : ['old-old', ...wanted.split(',')];
for (const pair of pairs) if (!/^(old|blood)-(old|blood)$/.test(pair)) throw new Error(`No such pair: ${pair}`);
type Kind = 'old' | 'blood';

const began = performance.now();
const results = new Map<string, Map<string, Record[]>>();
let failed = 0;
try {
  let turn: Promise<unknown> = Promise.resolve();
  await Promise.all(pairs.map(async (pair, i) => {
    const before = turn;
    let done = () => {};
    if (alone) { turn = new Promise<void>((next) => { done = next; }); await before; }
    const [hubKind, peerKind] = pair.split('-') as [Kind, Kind];
    const found = new Map<string, Record[]>();
    results.set(`${i}:${pair}`, found);
    const relay = await startRelay();
    const options = { old, blood, real: moves, extra: { OPENCHAMBER_RELAY_URL: relay.url } };
    const extra = (name: string) => ({ ...options.extra, ...(agents ? steered(name) : {}) });
    const hub = await startServer(`${i}-hub`, hubKind, { ...options, extra: extra(`${i}-hub`), ...(leads ? steeredLead(`${i}-hub`) : {}), identity: hubIdentity });
    const peer = await startServer(`${i}-peer`, peerKind, { ...options, extra: extra(`${i}-peer`), ...(leads ? steeredLead(`${i}-peer`) : {}), identity: peerIdentity });
    const door = await startDoor(() => peer.port);
    for (const [name, scene] of Object.entries(scenes)) {
      if (!only.test(name)) continue;
      const play = new Play(hub, peer, door, relay);
      try { await scene(play); } catch (error) { play.records.push({ step: 'scene broke', value: String(error).slice(0, 300) }); if (i === 0 && !replay) failed += 1; }
      await play.end();
      found.set(name, play.records);
    }
    door.stop();
    relay.stop();
    if (alone) { hub.child.kill('SIGTERM'); await hub.child.exited; done(); }
  }));
} finally { await stopAll(); }

type Line = { scene: string; step: string; value: Json };
const written = new Map<string, Record[]>();
if (replay) for (const line of readFileSync(replay, 'utf8').split('\n').filter(Boolean)) {
  const { scene, step, value } = JSON.parse(line) as Line;
  if (only.test(scene)) written.set(scene, [...(written.get(scene) ?? []), { step, value }]);
}
const measure = replay ? written : results.get('0:old-old') as Map<string, Record[]>;
if (record) writeFileSync(record, [...measure].flatMap(([scene, list]) => list.map((item) => `${JSON.stringify({ scene, ...item })}\n`)).join(''));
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
// A difference is accepted by its whole line. One that is gone has to leave the list too.
if (accepted) {
  const known = new Set(existsSync(accepted) ? readFileSync(accepted, 'utf8').split('\n').filter(Boolean) : []);
  const news = lines.filter((line) => !known.has(line));
  const gone = [...known].filter((line) => !lines.includes(line));
  for (const line of gone) console.log(`GONE ${line}`);
  lines.splice(0, lines.length, ...news);
  total = news.length + gone.length;
}
for (const line of lines) console.log(line);
if (out) writeFileSync(out, JSON.stringify(Object.fromEntries([...results].map(([pair, found]) => [pair, Object.fromEntries(found)])), null, 1));
console.log(`${measure.size} scenes, ${pairs.length} pairs, ${Math.round((performance.now() - began) / 1000)} s`);
process.exit((measure.size === 0 && only.source === '.') || failed > 0 ? 2 : total > 0 ? 1 : 0);
