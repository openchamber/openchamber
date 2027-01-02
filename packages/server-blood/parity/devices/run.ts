import { gunzipSync, gzipSync } from 'node:zlib';
import { spawn, spawnSync } from 'bun';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { isRecord, readJson, type Json } from './json.ts';
import { scenes } from './scene.ts';
import './enterprise.ts';
import './device.ts';
import './relay.ts';
import './access.ts';
import './slow.ts';
import './fault.ts';

const [checkout = '', binary = '', ...rest] = process.argv.slice(2);
const option = (name: string) => { const at = rest.indexOf(name); return at < 0 ? undefined : rest[at + 1]; };
const only = new RegExp(option('--only') ?? '.');
const [record, replay, pair] = [option('--record'), option('--replay'), option('--pair') ?? 'old-blood'];
type Played = { scene: string; failure: string; notes: [string, Json][] };
const playedOf = (value: Json): Played => {
  if (!isRecord(value)) throw new Error('a played scene must be an object');
  const { scene, failure, notes } = value;
  if (typeof scene !== 'string' || typeof failure !== 'string') throw new Error('a played scene needs scene and failure strings');
  if (!Array.isArray(notes)) throw new Error('a played scene needs a list of notes');
  const parsed: [string, Json][] = [];
  for (const note of notes) {
    if (!Array.isArray(note) || note.length !== 2) throw new Error('a note must be a string and a value');
    const [label, content] = note;
    if (typeof label !== 'string' || content === undefined) throw new Error('a note must be a string and a value');
    parsed.push([label, content]);
  }
  return { scene, failure, notes: parsed };
};
const savedOf = (text: string) => {
  const value = readJson(text);
  if (!isRecord(value)) throw new Error('a recording must be an object of scenes');
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, playedOf(one)]));
};
const saved: Record<string, Played> = replay ? savedOf(gunzipSync(readFileSync(replay)).toString()) : {};
const old = realpathSync(checkout);
const here = path.dirname(import.meta.dir);
const work = mkdtempSync(path.join(tmpdir(), 'parity-devices-'));

mkdirSync(path.join(work, 'sbin'));
writeFileSync(path.join(work, 'sbin/sudo'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });

const blood = path.join(work, 'package');
if (pair.includes('blood')) {
  for (const name of ['bin', 'dist', 'opencode']) mkdirSync(path.join(blood, name), { recursive: true });
  cpSync(path.dirname(realpathSync(binary)), path.join(blood, 'libexec'), { recursive: true, filter: (from) => !/\/(wf-store|npm-store)$/.test(from) });
  if (!existsSync(path.join(blood, 'libexec/server'))) cpSync(realpathSync(binary), path.join(blood, 'libexec/server'));
  symlinkSync('libexec/lib', path.join(blood, 'lib'));
  writeFileSync(path.join(blood, 'dist/index.html'), '<!doctype html><title>parity</title>', { mode: 0o644 });
  const made = spawnSync(['bash', path.join(here, '../integration/cli-native-package/build.sh'), path.join(blood, 'bin')]);
  if (made.exitCode !== 0) throw new Error(made.stderr.toString());
  spawnSync(['mv', path.join(blood, 'bin/openchamber-native'), path.join(blood, 'bin/openchamber')]);
  spawnSync(['mv', path.join(blood, 'bin/oc-cli-commands'), path.join(blood, 'libexec/oc-cli-commands')]);
  const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
  writeFileSync(path.join(blood, 'bin/openchamber-server'), `#!/bin/sh\nset -eu\nbase=/opt/openchamber\nmachine_policy=/etc/openchamber/policy.json\n${readFileSync(path.join(here, '../integration/startup-discovery/discover.sh'), 'utf8')}
LD_LIBRARY_PATH="$base/lib:${kit}" exec "$base/libexec/server" "$@"\n`, { mode: 0o755 });
  spawnSync(['chmod', '-R', 'go+rX,go-w', blood]);
}
const play = async (kind: string, name: string, number: number): Promise<Played> => {
  const out = path.join(work, `${number}.json`);
  const child = spawn(['bash', path.join(here, 'netns.sh'), process.execPath, path.join(import.meta.dir, 'play.ts'), kind, kind === 'old' ? old : blood, name, out],
    { env: { ...process.env, OLD_CHECKOUT: old, PATH: `${path.join(work, 'sbin')}:${process.env.PATH ?? ''}` }, stdout: 'ignore', stderr: 'pipe' });
  const timer = setTimeout(() => child.kill('SIGKILL'), Number(process.env.PATIENCE ?? 400) * 1000);
  const said = new Response(child.stderr).text();
  await child.exited;
  const words = await Promise.race([said, Bun.sleep(1000).then(() => '')]);
  clearTimeout(timer);
  if (process.env.SLOW) console.error(words);
  return existsSync(out) ? playedOf(readJson(readFileSync(out, 'utf8'))) : { scene: name, failure: `no result\n${words.slice(-2000)}`, notes: [] };
};
type Found = { scene: string; label: string; old: string; now: string };
const found: Found[] = [];
let compared = 0;
const short = (value: Json | undefined) => (value === undefined ? '(nothing)' : typeof value === 'string' ? value : JSON.stringify(value));
const apart = (left: Json | undefined, right: Json | undefined, at = ''): [string, string][] => {
  if (JSON.stringify(left) === JSON.stringify(right)) return [];
  if (Array.isArray(left) && Array.isArray(right) && left.length === right.length) {
    return left.flatMap((item, index) => apart(item, right[index], `${at}.${index}`));
  }
  if (isRecord(left) && isRecord(right)) {
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((key) => apart(left[key], right[key], `${at}.${key}`));
  }
  return [[`${at} ${short(left)}`, `${at} ${short(right)}`]];
};
const recorded: Record<string, Played> = {};
const queue = scenes.filter((item) => only.test(item.name));
const began = performance.now();
let number = 0;
await Promise.all(Array.from({ length: Number(option('--jobs') ?? 4) }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { name } = next;
    const [left = 'old', right = 'blood'] = pair.split('-');
    const [was, now] = await Promise.all([replay ? saved[name] ?? { scene: name, failure: 'not recorded', notes: [] } : play(left, name, number++), record && !binary ? undefined : play(right, name, number++)]);
    recorded[name] = was;
    if (process.env.PROGRESS) console.error(`${Math.round((performance.now() - began) / 1000)} s ${name}`);
    for (const [side, one] of [[left, was], [right, now]] as const) if (one?.failure) found.push({ scene: name, label: 'the scene itself', old: side, now: one.failure });
    if (!now) continue;
    const labels = [...new Set([...was.notes, ...now.notes].map(([label]) => label))];
    const [a, b] = [new Map(was.notes), new Map(now.notes)];
    for (const label of labels) {
      compared += 1;
      for (const [one, two] of apart(a.get(label), b.get(label))) found.push({ scene: name, label, old: one, now: two });
    }
  }
}));
const accepted = option('--accepted');
const rules = accepted ? readFileSync(accepted, 'utf8').split('\n').filter((line) => line && !line.startsWith('#')).map((line) => {
  const [scene = '', label = '', values = ''] = line.split('\t');
  return { line, scene: new RegExp(scene), label: new RegExp(label), values: new RegExp(values, 's'), used: 0 };
}) : [];
const decided = (row: Found) => { const [first = '', ...more] = row.label.split(': '); const [where, step] = more.length > 0 ? [`${row.scene}/${first}`, more.join(': ')] : [row.scene, row.label];
  const rule = rules.find((item) => item.scene.test(where) && item.label.test(step) && item.values.test(`${row.old} => ${row.now}`)); if (rule) rule.used += 1; return rule !== undefined; };
found.splice(0, found.length, ...found.filter((row) => !decided(row)));
if (!option('--only')) for (const rule of rules) if (rule.used === 0) found.push({ scene: 'the list of decisions', label: rule.line, old: 'found nothing', now: 'remove the line' });
rmSync(work, { recursive: true, force: true });
const kept = record && option('--only') && existsSync(record) ? savedOf(gunzipSync(readFileSync(record)).toString()) : {};
if (record) writeFileSync(record, gzipSync(`${JSON.stringify(Object.fromEntries(Object.entries({ ...kept, ...recorded }).sort(([a], [b]) => (a < b ? -1 : 1))))}\n`, { level: 9 }));
const out = option('--out');
if (out) writeFileSync(out, JSON.stringify({ compared, found, scenes: Object.keys(recorded).sort() }, null, 1));
const groups = new Map<string, Set<string>>();
for (const row of found) {
  const [first = '', ...more] = row.label.split(': ');
  const key = `${more.length > 0 ? more.join(': ') : row.label}\n  old ${row.old.slice(0, 300)}\n  now ${row.now.slice(0, row.label === 'the scene itself' ? 3000 : 300)}`;
  const seen = groups.get(key) ?? new Set();
  seen.add(more.length > 0 ? `${row.scene}/${first}` : row.scene);
  groups.set(key, seen);
}
for (const [key, seen] of groups) console.log(`${key}\n  in ${seen.size}: ${[...seen].join('; ').slice(0, 260)}`);
console.log(`${compared} steps in ${Object.keys(recorded).length} scenes, ${found.length} differences, ${Math.round((performance.now() - began) / 1000)} s`);
if (compared === 0 && !(record && !binary)) process.exit(2);
process.exit(found.length > 0 ? 1 : 0);
