// Plays the scenes of `scenes/` and compares two servers.
//   --group knowledge plays the scenes of that folder, sessions without it
//   bun chat/run.ts twice  <old checkout>                    the old server against itself: what differs is noise
//   bun chat/run.ts record <old checkout> <cases.jsonl>      writes what the old server did
//   bun chat/run.ts check  <old checkout> <cases.jsonl> <server binary>
// --report <file.md> writes a row per address of the group.
// Options: --only <regexp>, --jobs <n>, --out <file with every difference>, --accepted <file>, --seen <file for what the checked server did>
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import { openWorld } from '../world.ts';
import { startNetGuards } from '../netguard.ts';
import { play, show, type Ask, type Scene, type Transcript } from './play.ts';

const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(`--${name}`); return at < 0 ? undefined : args.splice(at, 2)[1]; };
const only = new RegExp(option('only') ?? '');
const group = option('group') ?? 'sessions';
// A folder of scenes and the number of its group in lab/routes/old-server.tsv.
const [folder, number] = ({ load: ['load', '00 '], sessions: ['scenes', '06 '], knowledge: ['knowledge', '07 '], workflows: ['scenes/workflows', '09 '], fields: ['settings', '03 '], leads: ['leads', '06 '] } as Record<string, [string, string]>)[group] ?? [];
if (!folder || !number) throw new Error(`No scenes for ${group}`);
const jobs = Number(option('jobs') ?? 6);
const out = option('out');
const acceptedPath = option('accepted');
const reportPath = option('report');
const seenPath = option('seen');
// Compares what an earlier check wrote with --seen instead of playing again.
const fromPath = option('from');
const before = new Map(fromPath ? readFileSync(fromPath, 'utf8').split('\n').filter(Boolean).map((line) => { const item = JSON.parse(line) as Transcript; return [item.scene, item] as const; }) : []);
const seen: Transcript[] = [];
const place = path.join(import.meta.dir, folder);
const [mode = '', old = '', casesPath = '', binary = ''] = args;
if (!['twice', 'record', 'check'].includes(mode) || !old || (mode !== 'twice' && !casesPath) || (mode === 'check' && !binary)) throw new Error('Usage: see the head of chat/run.ts');

const scenes: Scene[] = [];
for (const file of readdirSync(place).filter((name) => name.endsWith('.ts') && name !== 'kit.ts').sort()) {
  const { scenes: some } = await import(path.join(place, file)) as { scenes: Scene[] };
  scenes.push(...some);
}
// Both servers say once after a start that the statuses are ready. On a busy machine that comes after the stream opens.
if (group === 'knowledge') for (const scene of scenes) scene.quiet = [...(scene.quiet ?? []), '^openchamber:session-statuses-ready$'];
const twins = scenes.map((scene) => scene.id).filter((id, i, all) => all.indexOf(id) !== i);
if (twins.length > 0) throw new Error(`Two scenes are called ${twins.join(', ')}`);
const chosen = scenes.filter((scene) => only.test(scene.id));

const brief = (value: Json | undefined) => { const text = value === undefined ? 'nothing' : typeof value === 'string' ? value : JSON.stringify(value); return (text.length > 300 ? `${text.slice(0, 300)}…` : text).replaceAll('\n', '⏎'); };
// Every difference as "place: old -> new".
const differ = (at: string, a: Json | undefined, b: Json | undefined, found: string[]) => {
  if (Bun.deepEquals(a, b)) return;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && (!Array.isArray(a) || a.length === (b as Json[]).length)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) differ(`${at}.${key}`, (a as Record<string, Json>)[key], (b as Record<string, Json>)[key], found);
    return;
  }
  found.push(`${at}: ${brief(a)} -> ${brief(b)}`);
};
// Lines both lists have in the same order stay. What is left over was lost or added.
const lines = (at: string, a: string[], b: string[], found: string[]) => {
  const size = a.map(() => 0).concat(0).map(() => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) (size[i] as Uint16Array)[j] = a[i] === b[j] ? ((size[i + 1] as Uint16Array)[j + 1] as number) + 1 : Math.max((size[i + 1] as Uint16Array)[j] as number, (size[i] as Uint16Array)[j + 1] as number);
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i += 1; j += 1; }
    else if (j >= b.length || i < a.length && ((size[i + 1] as Uint16Array)[j] as number) >= ((size[i] as Uint16Array)[j + 1] as number)) { found.push(`${at} ${i + 1} lost: ${(a[i] as string).slice(0, 400)}`); i += 1; }
    else { found.push(`${at} ${j + 1} added: ${(b[j] as string).slice(0, 400)}`); j += 1; }
  }
};
// A server that keeps one more internal name shifts the number of every later one. Within a line, or within one answer, the numbers start anew.
const fresh = (text: string) => { const known = new Map<string, number>(); return text.replace(/<(uuid|msg|ses|squad|secret|nonce) \d+>/g, (name, kind: string) => { if (!known.has(name)) known.set(name, known.size + 1); return `<${kind} ${known.get(name)}>`; }); };
const renumbered = (t: Transcript): Transcript => ({
  ...t, // A squad's revision only counts internal writes.
  took: t.took.map((step) => JSON.parse(fresh(JSON.stringify(step)).replace(/"revision":\d+/g, '"revision":0').replace(/"id":"[0-9a-f]{24}"/g, '"id":"<client>"')
    // Whether a look at the method began when the switch answers is a race. The overview after it tells.
    ) as typeof step).map((step, i, all) => all.slice(i + 1).some((next) => JSON.stringify(next.body ?? null).includes('"strategy":'))
      ? { ...step, body: JSON.parse(JSON.stringify(step.body ?? null).replace(',"reason":"brief"', '').replace(/"nextReviewInMs":("[^"]*"|\d+|null)/, '"nextReviewInMs":0')) } as typeof step : step),
  events: t.events.map(fresh), queue: t.queue.map(fresh), // Both servers call a chat idle two seconds after its turn, and check on a silent agent at the same moment.
  aside: t.aside.filter((event) => !/"phase":"idle".*openchamber:session-activity/.test(event)).map(fresh), sent: t.sent.map(fresh), marks: t.marks.map(fresh), reads: t.reads.map(fresh),
});
// Names and counters inside a table that no answer shows, and rows that count how often a background pass looked.
const inside = (name: string, value: Json | undefined): Json | undefined => {
  // Alerts on their way, seen in between or not, and how one stretch of work was cut into rows. How much of
  // the time of a lead is already saved is a race too; the overview shows all of it.
  if (['table pool_schedule', 'table watch_deliveries', 'table lead_intervals'].includes(name)) return undefined;
  const bare = (item: Json): Json => Array.isArray(item) ? item.map(bare) : !item || typeof item !== 'object' ? item
    : Object.fromEntries(Object.entries(item).filter(([key, one]) => !['batchWakes', 'revision', 'token'].includes(key) && !(key === 'muted' && one === false) && !(key === 'failures' && one === 0)).map(([key, one]) => [key, bare(one as Json)]));
  if (!Array.isArray(value)) return value === undefined ? undefined : bare(value);
  const rows = (name === 'table lead_clocks' ? value.map((row) => ({ ...row as Record<string, Json>, elapsed: 0 })) : value).filter((row) => !(name === 'table lead_facts' && JSON.stringify(row).includes('"source":"pool"'))).map(bare);
  const shape = (row: Json) => JSON.stringify(row).replace(/<(uuid|msg|ses|squad|secret|nonce) \d+>/g, '<$1>');
  const sorted = [...rows].sort((x, y) => (shape(x) < shape(y) ? -1 : 1));
  return sorted.length === 0 ? undefined : sorted.map((row) => JSON.parse(fresh(JSON.stringify(row))) as Json);
};
export function compare(a: Transcript, b: Transcript): string[] {
  const found: string[] = [];
  const files = new Set<string>();
  // The number of the server process hangs on how many processes its start took.
  [a, b] = [a, b].map((t) => ({ ...t, took: JSON.parse(JSON.stringify(t.took).replace(/"ownerPid":\d+/g, '"ownerPid":0')) as Transcript['took'] })) as [Transcript, Transcript];
  if (group === 'leads') [a, b] = [renumbered(a), renumbered(b)];
  for (const [i, first] of a.took.entries()) {
    const second = b.took[i];
    const at = `${i + 1} ${first.at}`;
    if (!second) { found.push(`${at}: the scene ended early`); break; }
    if (first.status !== second.status) { found.push(`${at} status: ${first.status} ${brief(first.body)} -> ${second.status} ${brief(second.body)}`); }
    else differ(`${at} answer`, first.body, second.body, found);
    if (first.status === second.status) differ(`${at} header`, first.headers, second.headers, found);
    if (first.missed !== second.missed) found.push(`${at}: ${first.missed ?? 'came'} -> ${second.missed ?? 'came'}`);
    // A file that differs once differs in every later step too.
    for (const name of new Set([...Object.keys(first.files ?? {}), ...Object.keys(second.files ?? {})])) {
      if (group === 'leads' && name.startsWith('table ')) continue;
      if (files.has(name)) continue;
      const before = found.length;
      differ(`${at} file ${name}`, first.files?.[name], second.files?.[name], found);
      if (found.length > before) files.add(name);
    }
  }
  if (group === 'leads') {
    // When a background pass writes a row against the answer before it is chance. What the tables end with is not.
    const last = (t: Transcript) => Object.fromEntries(t.took.flatMap((step) => Object.entries(step.files ?? {})).filter(([name]) => name.startsWith('table ')));
    const [before, after] = [last(a), last(b)];
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) differ(`end ${name}`, inside(name, before[name]), inside(name, after[name]), found);
  }
  if (group === 'leads') {
    // "Read it again" may come more than once for a change. What counts is that one comes after the last change.
    const signal = /"type":"(openchamber:lead-overview-changed|openchamber:watch-changed|openchamber:source-control\.activity)"/;
    // Blood says it with the start of a turn, the old server after the marks of that start.
    const status = /"type":"openchamber:session-(status|activity)"/;
    const last = (list: string[], kind: string) => { const at = list.findLastIndex((line) => line.includes(kind)); return at < 0 ? -1 : list.slice(0, at).filter((line) => !signal.test(line) && !status.test(line)).length; };
    for (const kind of new Set([...a.events, ...b.events].flatMap((line) => signal.exec(line)?.[1] ?? []))) {
      const [before, after] = [last(a.events, kind), last(b.events, kind)];
      if (kind.includes('source-control')) continue; // The Git group compares it.
      if (after < before - 2) found.push(`last ${kind}: earlier than the last change`);
    }
    [a, b] = [a, b].map((t) => ({ ...t, events: t.events.filter((line) => !signal.test(line)), sockets: Object.fromEntries(Object.entries(t.sockets).map(([name, list]) => [name, list.filter((line) => !signal.test(line))])) })) as [Transcript, Transcript];
    // Here two agents start side by side, or a recap and an ended command race the next answer. What is said counts, its order is chance.
    if (['leads-no-lead', 'leads-squad-messages', 'leads-squad-early-plan', 'leads-work-send-result', 'leads-job-at-work'].includes(a.scene)) [a, b] = [a, b].map((t) => ({ ...t, events: t.events.map((line) => line.replace(/msg_stub\d+/g, 'msg_stub')).sort(), sent: [...t.sent].sort() })) as [Transcript, Transcript];
  }
  lines('event', a.events, b.events, found);
  const chat = (line: string) => /"sessionID":"([^"]*)"/.exec(line)?.[1] ?? '';
  const apart = (list: string[]) => (scenes.find((scene) => scene.id === a.scene)?.apart ? list.map((line, i) => ({ line, i })).sort((x, y) => (chat(x.line) < chat(y.line) ? -1 : chat(x.line) > chat(y.line) ? 1 : x.i - y.i)).map(({ line }) => line) : list);
  lines('queue event', apart(a.queue), apart(b.queue), found);
  lines('aside', a.aside, b.aside, found);
  // Blood names queued messages itself, so a crash does not send one twice. A name only the old server gave is lost.
  const named = / ((?:\{|.*,))"id":"<msg \d+>",?/;
  const bare = (line: string) => (/\/(?:prompt|synthetic)(\?\S*)? /.test(line) ? line.replace(named, ' $1') : line.startsWith('POST /api/session ') ? line.replace(/"id":"ses_stub\d+",/, '') : line);
  const count = (list: string[]) => list.filter((line) => bare(line) !== line).length;
  if (count(a.sent) > count(b.sent)) found.push(`sent: ${count(a.sent)} prompts with an id -> ${count(b.sent)}`);
  lines('sent', a.sent.map(bare), b.sent.map(bare), found);
  lines('mark', a.marks, b.marks, found);
  lines('read', a.reads, b.reads, found);
  // How often the relay is asked the same again depends on how long the scene took.
  const once = (list: string[] = []) => list.filter((item, i) => !(item.includes('/h/sync ') && item === list[i - 1]));
  lines('asked', once(a.asked), once(b.asked), found);
  for (const name of new Set([...Object.keys(a.sockets), ...Object.keys(b.sockets)])) lines(`socket ${name}`, a.sockets[name] ?? [], b.sockets[name] ?? [], found);
  return found;
}

const began = Date.now();
const recorded = new Map<string, Transcript>();
if (mode === 'check' || mode === 'record' && existsSync(casesPath)) for (const line of readFileSync(casesPath, 'utf8').split('\n').filter(Boolean)) { const item = JSON.parse(line) as Transcript; recorded.set(item.scene, item); }
const accepted = new Map<string, string[]>();
if (acceptedPath && existsSync(acceptedPath)) for (const line of readFileSync(acceptedPath, 'utf8').split('\n')) { if (!line || line.startsWith('#')) continue; const [id = '', what = ''] = line.split('\t'); accepted.set(id, [...accepted.get(id) ?? [], what]); }
const wrong: string[] = [];
// Addresses of the group, as the list of the old server names them.
type Row = { asked: number; scenes: Set<string>; roles: Set<string>; wrong: number; accepted: number };
const requests = new Map<string, Row>();
const routes = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').map((line) => line.split('\t')).filter((cells) => cells[0]?.startsWith(number))
  .map(([, method = '', where = '']) => ({ name: `${method} ${where}`, method: method === 'WS' ? 'GET' : method, open: where.split('{').length, test: new RegExp(`^${where.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]*\}/g, '[^/]+')}/?$`) }))
  .sort((a, b) => a.open - b.open);
const asks = (step: Scene['steps'][number] | undefined): Ask[] => (!step ? [] : 'together' in step ? step.together : 'path' in step ? [step as Ask] : []);
const row = (ask: Ask): Row => {
  const [method = 'GET', where = ''] = 'socket' in ask ? ['GET', ask.path] : show({ ...ask, as: 'owner' }).split(' ');
  const plain = where.split('?')[0] as string;
  const name = routes.find((item) => item.method === method && item.test.test(plain))?.name ?? `${method} ${plain}`;
  const line = requests.get(name) ?? { asked: 0, scenes: new Set(), roles: new Set(), wrong: 0, accepted: 0 };
  requests.set(name, line);
  return line;
};
const todo = [...chosen];
let played = 0;
const world = chosen.some((scene) => scene.world) && (mode !== 'check' || binary) ? await openWorld(Math.min(jobs, chosen.length)) : undefined;
const guards = process.env.PARITY_NET ? undefined : startNetGuards(Math.min(jobs, chosen.length));
await Promise.all(Array.from({ length: Math.min(jobs, chosen.length) }, async (_, worker) => {
  const outside = world && { world, number: worker };
  const deny = guards?.at(worker);
  for (let scene = todo.shift(); scene; scene = todo.shift()) {
    try {
      const first = mode === 'check' ? recorded.get(scene.id) : await play(scene, old, '', outside, deny);
      if (!first) { wrong.push(`${scene.id}\tnot recorded`); continue; }
      played += 1;
      if (mode === 'record') { recorded.set(scene.id, first); continue; }
      const second = before.get(scene.id) ?? await play(scene, old, mode === 'check' ? binary : '', outside, deny);
      if (seenPath) seen.push(second);
      const mine = accepted.get(scene.id) ?? [];
      const found = compare(first, second);
      for (const item of found) if (!mine.includes(item)) wrong.push(`${scene.id}\t${item}`);
      // "12 GET /path as role status: …" belongs to step 12.
      for (const item of found) { const at = Number(/^(\d+) /.exec(item)?.[1] ?? 0); if (at > 0) for (const ask of asks(scene.steps[at - 1])) row(ask)[mine.includes(item) ? 'accepted' : 'wrong'] += 1; }
      for (const item of mine) if (!found.includes(item)) wrong.push(`${scene.id}\t${item}\tsame again, remove it from the accepted list`);
      for (const ask of scene.steps.flatMap(asks)) { const line = row(ask); line.asked += 1; line.scenes.add(scene.id); line.roles.add(ask.as ?? 'owner'); }
    } catch (error) { wrong.push(`${scene.id}\tbroke: ${String((error as Error).message).slice(0, 1200)}`); }
  }
}));
guards?.stop();
world?.stop();
if (mode === 'record') writeFileSync(casesPath, `${[...recorded.values()].filter((item) => scenes.some((scene) => scene.id === item.scene)).sort((a, b) => (a.scene < b.scene ? -1 : 1)).map((item) => JSON.stringify(item)).join('\n')}\n`);
wrong.sort();
if (reportPath) {
  const body = [...routes].sort((a, b) => (a.name.slice(a.name.indexOf(' ')) < b.name.slice(b.name.indexOf(' ')) ? -1 : 1)).map(({ name }) => {
    const line = requests.get(name);
    return `| \`${name}\` | ${line?.asked ?? 0} | ${line?.scenes.size ?? 0} | ${[...line?.roles ?? []].sort().join(', ') || 'none'} | ${line?.wrong ?? 0} | ${line?.accepted ?? 0} |`;
  });
  writeFileSync(reportPath, `| Address | Requests | Scenes | Callers | Differences | Accepted |\n|---|---:|---:|---|---:|---:|\n${body.join('\n')}\n`);
}
if (seenPath) writeFileSync(seenPath, seen.map((item) => `${JSON.stringify(item)}\n`).join(''));
if (out) writeFileSync(out, `${wrong.join('\n')}\n`);
for (const line of wrong.slice(0, 80)) console.log(line.slice(0, 700));
if (wrong.length > 80) console.log(`… ${wrong.length - 80} more${out ? ` in ${out}` : ', use --out'}`);
console.log(`${mode}: ${played} of ${chosen.length} scenes, ${wrong.length} differences in ${new Set(wrong.map((line) => line.split('\t')[0])).size} scenes, ${Math.round((Date.now() - began) / 1000)} s`);
process.exit(played === 0 ? 2 : wrong.length > 0 ? 1 : 0);
