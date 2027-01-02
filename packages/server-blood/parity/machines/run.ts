import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { brief, differences, type Diff } from '../compare.ts';
import type { Json } from '../model.ts';
import { fields, parsed, text as fieldText } from './fields.ts';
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
// One of several shares of the scenes, each on servers of its own.
const [share, shares] = (take('--share') || '1/1').split('/').map(Number) as [number, number];
const record = take('--record');
const replay = take('--replay');
const accepted = take('--accepted');
const moves = args.includes('--moves');
if (moves) args.splice(args.indexOf('--moves'), 1);
const agents = args.includes('--agents');
if (agents) args.splice(args.indexOf('--agents'), 1);
const alone = args.includes('--domain');
if (alone) args.splice(args.indexOf('--domain'), 1);
const leads = args.includes('--leads');
if (leads) args.splice(args.indexOf('--leads'), 1);
const scenes = leads ? leadScenes : agents ? agentScenes : moves ? moveScenes : alone ? domainScenes : allScenes;
// These three take as long as all the others together.
const SECOND = new Set(['the life of a space', 'the work of a space comes back', 'requests, chats and events of a space']);
// What these scenes look at was left by scenes before them, so a filter plays those too.
const NEEDS: { [name: string]: string[] } = {
  'a machine asks for a third one': ['status of this computer'],
  'files and work of another computer': ['status of this computer', 'a machine asks for a third one', 'pair through the relay only'],
  'events of another computer': ['add with a password'],
  'sessions of another computer': ['add with a password', 'events of another computer'],
  'a project for another computer': ['add with a password', 'events of another computer'],
};
const chosen = Object.keys(scenes).filter((name) => only.test(name));
const mine = (name: string) => (chosen.includes(name) || chosen.some((one) => NEEDS[one]?.includes(name))) && (shares === 1 || SECOND.has(name) === (share === 2));
const [old = '', blood = '', wanted = 'old-old,blood-old,old-blood,blood-blood'] = args;
if (!old || !blood) throw new Error('Usage: run.ts <old checkout> <blood binary> [pairs] [--only regexp] [--out file]');
const pairs = replay ? ['blood-blood'] : ['old-old', ...wanted.split(',')];
for (const pair of pairs) if (!/^(old|blood)-(old|blood)$/.test(pair)) throw new Error(`No such pair: ${pair}`);
type Kind = 'old' | 'blood';
const parsePair = (pair: string): [Kind, Kind] => {
  const [hub, peer] = pair.split('-');
  if ((hub !== 'old' && hub !== 'blood') || (peer !== 'old' && peer !== 'blood')) throw new Error(`No such pair: ${pair}`);
  return [hub, peer];
};

const began = performance.now();
const results = new Map<string, Map<string, Record[]>>();
let failed = 0;
const seconds: [string, number][] = [];
try {
  let turn: Promise<unknown> = Promise.resolve();
  await Promise.all(pairs.map(async (pair, i) => {
    const before = turn;
    let done = () => {};
    if (alone) { turn = new Promise<void>((next) => { done = next; }); await before; }
    const [hubKind, peerKind] = parsePair(pair);
    const found = new Map<string, Record[]>();
    results.set(`${i}:${pair}`, found);
    const relay = await startRelay();
    const options = { old, blood, real: moves, extra: { OPENCHAMBER_RELAY_URL: relay.url } };
    const extra = (name: string) => {
      const env = { ...options.extra };
      if (agents) Object.assign(env, steered(name));
      return env;
    };
    const hubOptions = { ...options, extra: extra(`${i}-hub`) };
    if (leads) Object.assign(hubOptions, steeredLead(`${i}-hub`));
    const hub = await startServer(`${i}-hub`, hubKind, { ...hubOptions, identity: hubIdentity });
    const peerOptions = { ...options, extra: extra(`${i}-peer`) };
    if (leads) Object.assign(peerOptions, steeredLead(`${i}-peer`));
    const peer = await startServer(`${i}-peer`, peerKind, { ...peerOptions, identity: peerIdentity });
    const door = await startDoor(() => peer.port);
    for (const [name, scene] of Object.entries(scenes)) {
      if (!mine(name)) continue;
      const start = performance.now();
      const play = new Play(hub, peer, door, relay);
      try { await scene(play); } catch (error) { console.log(`${name} broke: ${String(error).slice(0, 300)}`); play.records.push({ step: 'scene broke', value: String(error).slice(0, 300) }); if (i === 0 && !replay) failed += 1; }
      await play.end();
      seconds.push([name, Math.round((performance.now() - start) / 1000)]);
      found.set(name, play.records);
    }
    door.stop();
    relay.stop();
    if (alone) { hub.child.kill('SIGTERM'); await hub.child.exited; done(); }
  }));
} finally { await stopAll(); }

const written = new Map<string, Record[]>();
if (replay) for (const raw of readFileSync(replay, 'utf8').split('\n').filter(Boolean)) {
  const row = fields(parsed(raw));
  const scene = fieldText(row.scene);
  const step = fieldText(row.step);
  const value = row.value;
  if (mine(scene)) written.set(scene, [...(written.get(scene) ?? []), { step, value }]);
}
const measure = replay ? written : results.get('0:old-old');
if (!measure) throw new Error('The old pair was not played');
if (record) writeFileSync(record, [...measure].flatMap(([scene, list]) => list.map((item) => `${JSON.stringify({ scene, ...item })}\n`)).join(''));
const text = (list: Record[]) => list.map((item) => item.step);
const known = new Set(accepted && existsSync(accepted) ? readFileSync(accepted, 'utf8').split('\n').filter(Boolean) : []);
let total = 0;
const lines: string[] = [];
for (const [pair, found] of results) {
  if (pair === '0:old-old') continue;
  const from = lines.length; let steps = 0;
  for (const [name, old] of measure) {
    const now = found.get(name) ?? [];
    steps += old.length;
    if (text(old).join('\n') !== text(now).join('\n')) { lines.push(`${pair} | ${name} | other steps | ${brief(text(old).filter((item) => !text(now).includes(item)))} | ${brief(text(now).filter((item) => !text(old).includes(item)))}`); }
    for (const item of old) {
      const other = now.find((candidate) => candidate.step === item.step);
      if (!other) continue;
      const diffs: Diff[] = [];
      differences('', item.value, other.value, diffs);
      for (const diff of diffs) { lines.push(`${pair} | ${name} | ${item.step}${diff.name} | ${diff.old} | ${diff.now}`); }
    }
  }
  const all = lines.slice(from); const fresh = all.filter((line) => !known.has(line)).length;
  total += fresh;
  console.log(`${pair}: ${steps} steps, ${fresh} differences${fresh < all.length ? `, ${all.length - fresh} accepted` : ''}`);
}
if (accepted) {
  const news = lines.filter((line) => !known.has(line));
  // An accepted line of a scene this run left out is not gone.
  const gone = [...known].filter((line) => !lines.includes(line) && mine(line.split(' | ')[1] ?? ''));
  for (const line of gone) console.log(`GONE ${line}`);
  lines.splice(0, lines.length, ...news);
  total = news.length + gone.length;
}
for (const line of lines) console.log(line);
if (out) writeFileSync(out, JSON.stringify(Object.fromEntries([...results].map(([pair, found]) => [pair, Object.fromEntries(found)])), null, 1));
console.log(`slowest: ${seconds.sort((a, b) => b[1] - a[1]).slice(0, 30).map(([name, took]) => `${name} ${took} s`).join(', ')}`);
console.log(`${measure.size} scenes, ${pairs.length} pairs, ${Math.round((performance.now() - began) / 1000)} s`);
process.exit((measure.size === 0 && only.source === '.') || failed > 0 ? 2 : total > 0 ? 1 : 0);
