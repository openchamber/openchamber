// Plays the scenes of the OpenCode configuration group to every server of one stand and compares
// the answer, the files below /p and the requests that reached OpenCode.
//   bun opencode/run.ts <state.json> <old|server name> <out.json> [--only <regexp>] [--record <cases.jsonl>] [--replay <cases.jsonl>]
// `--record` keeps what the old server did, `--replay` plays one server against that. `old` compares the old server with its second copy and must find nothing.
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { quietHeaders } from '../compare.ts';
import { tokens } from '../fixtures.ts';
import type { Json } from '../model.ts';
import type { Server } from '../stand.ts';
import { scenes, type Scene, type Step } from './scenes.ts';
import { OUTSIDE } from './wire.ts';

const [statePath = '', target = '', out = '', ...rest] = process.argv.slice(2);
if (!out) throw new Error('Usage: run.ts <state.json> <old|name> <out.json> [--only <regexp>] [--record <cases.jsonl>]');
const option = (name: string) => { const at = rest.indexOf(name); return at < 0 ? undefined : rest[at + 1]; };
const only = new RegExp(option('--only') ?? '.');
const { servers } = await Bun.file(statePath).json() as { servers: Server[] };
const replay = option('--replay');
const old = servers[0] as Server;
const other = servers.find((server) => server.name === (target === 'old' ? 'b' : target));
if (!other) throw new Error(`No server ${target}`);

// Files of the running process and of other groups.
const quiet = [/^data\/(logs|run|bin|plugins|backups|chats|worktrees)\//, /^data\/(runtime-bridge|projects|session-|sessions|message-|queue|notif|push|update|usage|models|skills-catalog-cache|dispatch|relay|jwt|ui-|remote|client|cloudflare|satellites)/,
  /\.sqlite(-shm|-wal)?$|guest-plugin-secret-bindings\.json$|\.usage-claim-\d+$|\.lock(\.\d+)?$|\.last-good$|\.sock$|\.tmp\b/, /^home\/\.(cache|npm|local\/state)\//, /^tmp\//, /^home\/\.claude/];
type Entry = { mode: number; text?: string; link?: string };
// A repository that Git on the stand takes for https://github.com/<name>.git. Both copies get the same commits.
const repo = (root: string, name: string, files: Record<string, string>) => {
  const dir = path.join(root, 'tmp/github', `${name}.git`);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { stdio: 'pipe', env: { PATH: process.env.PATH, HOME: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2026-01-02T03:04:05Z', GIT_COMMITTER_DATE: '2026-01-02T03:04:05Z' } });
  git('init', '-q', '-b', 'main'); git('config', 'uploadpack.allowFilter', 'true'); git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(dir, file); mkdirSync(path.dirname(full), { recursive: true });
    if (text.startsWith('-> ')) symlinkSync(text.slice(3), full); else writeFileSync(full, text);
    if (file.endsWith('.sh')) chmodSync(full, 0o755);
  }
  git('add', '-A'); git('commit', '-q', '-m', 'Skills'); git('branch', 'next'); git('tag', 'v1');
  writeFileSync(path.join(root, 'home/.gitconfig'), '[url "file:///p/tmp/github/"]\n\tinsteadOf = https://github.com/\n');
};
const look = (root: string, at = '', into = new Map<string, Entry>()) => {
  for (const entry of readdirSync(path.join(root, at), { withFileTypes: true })) {
    const name = at ? `${at}/${entry.name}` : entry.name;
    if (quiet.some((rule) => rule.test(entry.isDirectory() ? `${name}/` : name)) || /^(log|err)\.txt$/.test(name)) continue;
    const full = path.join(root, name);
    try {
      const mode = lstatSync(full).mode & 0o777;
      if (entry.isSymbolicLink()) into.set(name, { mode: 0, link: readlinkSync(full) });
      else if (entry.isDirectory()) { into.set(`${name}/`, { mode }); look(root, name, into); }
      else if (entry.isFile()) into.set(name, { mode, text: readFileSync(full, 'latin1') });
    } catch { /* gone meanwhile */ }
  }
  return into;
};
const same = (a?: Entry, b?: Entry) => a?.mode === b?.mode && a?.text === b?.text && a?.link === b?.link;
const restore = (root: string, want: Map<string, Entry>) => {
  const now = look(root);
  for (const name of [...now.keys()].reverse()) if (!want.has(name)) rmSync(path.join(root, name), { recursive: true, force: true });
  for (const [name, entry] of want) {
    if (same(now.get(name), entry)) continue;
    const full = path.join(root, name);
    if (name.endsWith('/')) { mkdirSync(full, { recursive: true }); chmodSync(full, entry.mode); continue; }
    rmSync(full, { recursive: true, force: true });
    mkdirSync(path.dirname(full), { recursive: true });
    if (entry.link !== undefined) symlinkSync(entry.link, full);
    else { writeFileSync(full, entry.text as string, 'latin1'); chmodSync(full, entry.mode); }
  }
};
// The outside world: a provider with a list of models and the page a sign-in returns to. It answers what it was asked with.
const models = { data: [{ id: 'one', owned_by: 'x', context_length: 1000, created: 1700000000 }, { id: 'two', name: 'Two' }, { id: 'one' }] };
const odd: Record<string, () => Response> = {
  empty: () => Response.json({ data: [] }), wrong: () => Response.json({ hello: 1 }), text: () => new Response('<html>'), fail: () => Response.json({ error: { message: 'Broken inside' } }, { status: 500 }), missing: () => new Response('no', { status: 404 }),
  moved: () => new Response(null, { status: 302, headers: { location: '/v1/models' } }), limited: () => new Response('slow down', { status: 429 }), forbidden: () => new Response('no', { status: 403 }), named: () => Response.json({ models: [{ name: 'models/three', displayName: 'Three' }, 'four'] }), twice: () => Response.json([{ id: 'five' }, { id: 'five' }, 6, { id: '' }]),
  rich: () => Response.json({ data: [{ id: 'six', name: 'Six', description: 'd', context_length: 5, top_provider: { context_length: 4, max_completion_tokens: 3 }, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, pricing: { prompt: '0.000001', completion: '0.000002' }, supported_parameters: ['tools', 'reasoning'] }] }),
};
const world = Bun.serve({ hostname: '127.0.0.1', port: OUTSIDE, fetch(request) {
  const url = new URL(request.url); const [, kind = ''] = url.pathname.split('/');
  // A classifier. `judge` names what it was asked by the status it answers with.
  if (kind === 'decide') return Response.json({ answers: { probe: { choice: 'blue', confidence: 1 } } });
  if (kind === 'judge') return request.text().then((text) => new Response('no', { status: 400 + Number(Bun.hash(JSON.stringify([JSON.parse(text), request.headers.get('authorization'), request.headers.get('content-type')])) % 90n) }));
  if (odd[kind]) return odd[kind]();
  if (kind === 'v1' || kind === 'v2') {
    if (request.headers.get('authorization') !== 'Bearer good') return Response.json({ error: 'key' }, { status: 401 });
    return Response.json({ data: [...models.data, { id: `${url.pathname}${url.search} ${request.headers.get('x-one')} ${request.headers.get('accept')}` }] });
  }
  return new Response(`${request.method} ${url.pathname}${url.search}`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
} });
const near = (value: number) => Math.abs(value - Date.now()) < 86_400_000;
const calmText = (text: string, server: Server) => text.replaceAll(server.url, '<server>').replaceAll(new RegExp(`(?<![\\da-z])${new URL(server.url).port}(?![\\da-z])`, 'g'), '<port>')
  .replaceAll(/[^"\s]*\/opencode-server(?=["/])/g, '<bundled>')
  .replaceAll(/\b\d{4}-\d\d-\d\dT[\d:.]+Z/g, (at) => (near(Date.parse(at)) ? '<now>' : at)).replaceAll(/\b1\d{12}(\.\d+)?\b/g, (at) => (near(Number(at)) ? '<now ms>' : at))
  .replaceAll(/(callback_port\\*": ?)(?!45871)\d+/g, '$1<free port>').replaceAll(/"(?!45871)\d+(": \{\s*"name": "docs")/g, '"<free port>$1')
  .replaceAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/g, '<uuid>')
  // The digest covers the random ID of the installation.
  .replaceAll(/(contentDigest\\?"\s*:\s*\\?")[0-9a-f]{64}/g, '$1<digest>')
  .replaceAll(/"ms":\d+/g, '"ms":<took>')
  // A download of skills runs git in the old server and a library in Blood, each with words of its own.
  .replaceAll(/"kind":"networkError","message":"(?:Cloning into [^"\\]*(?:\\.[^"\\]*)*|Failed to clone repository)"/g, '"kind":"networkError","message":"<clone failed>"');
type Seen = { status: number; headers: Record<string, string>; text: string; files: Record<string, string>; sent: string[] };
const auth = (server: Server, who: Step['who'] = 'owner'): Record<string, string> => {
  const own = { origin: server.url, 'sec-fetch-site': 'same-origin' };
  if (who === 'owner') return { ...own, cookie: server.cookie };
  if (who === 'none') return own;
  return { authorization: `Bearer ${who === 'hub' ? tokens.hub : tokens.paired}` };
};
// Group 02 owns these two files: the old server writes every default into them, Blood only what changed.
const OURS = ['skillCatalogs', 'globalBehaviorPrompt', 'responseStyleEnabled', 'responseStylePreset', 'responseStyleCustomInstructions', 'opencodeBinary', 'projects'];
const settingsOf = (text: string): string => {
  const doc = JSON.parse(text) as Record<string, Json>;
  const fields = (doc['fields'] ?? {}) as Record<string, { value?: Json }>;
  return JSON.stringify(OURS.map((key) => [key, doc[key] ?? fields[key]?.value]).filter(([, value]) => value !== undefined));
};
const isSettings = (name: string) => name === 'data/settings.json' || name === 'data/preferences.json';
const describe = (entry?: Entry) => (!entry ? '<removed>' : entry.link !== undefined ? `-> ${entry.link}` : `${entry.mode.toString(8)} ${entry.text ?? 'folder'}`);
const parse = (text: string): Json | undefined => { try { return JSON.parse(text); } catch { return undefined; } };
// Each server signs what it showed with a secret of its own, so a later step repeats what this one answered.
const shown = new Map<string, Record<string, string>>();
const repeat = (server: Server, text: string) => text.replaceAll(/<shown (version|fingerprint)>/g, (_, key: string) => shown.get(server.name)?.[key] ?? 'nothing');
const ask = async (server: Server, step: Step, before: Map<string, Entry>): Promise<Seen> => {
  const headers: Record<string, string> = { 'accept-encoding': 'identity', ...auth(server, step.who), ...step.headers };
  const init: RequestInit = { method: step.method, headers, redirect: 'manual', signal: AbortSignal.timeout(20_000) };
  if (step.raw !== undefined || step.body !== undefined) {
    init.body = repeat(server, step.raw ?? JSON.stringify(step.body));
    headers['content-type'] ??= 'application/json';
  }
  const answer = await fetch(server.url + step.target, init);
  let said = '';
  if (!step.first || !answer.ok || !answer.body) said = await answer.text();
  else { const reader = answer.body.getReader(); const text = new TextDecoder(); while (!said.includes('\n\n')) { const piece = await reader.read(); if (piece.done) break; said += text.decode(piece.value, { stream: true }); } await reader.cancel(); said = said.split('\n\n')[0] as string; }
  const row = parse(said);
  if (row && typeof row === 'object' && !Array.isArray(row)) for (const key of ['version', 'fingerprint']) if (typeof row[key] === 'string') shown.set(server.name, { ...shown.get(server.name), [key]: row[key] });
  const text = calmText(said, server).replaceAll(/"version":"[0-9a-f]{64}"/g, '"version":"<signed>"');
  const seen: Seen = { status: answer.status, headers: {}, text, files: {}, sent: [] };
  for (const [name, value] of answer.headers) if (!(name in quietHeaders)) seen.headers[name] = name === 'etag' ? value.replace(/"[^"]*"/, '<etag>') : calmText(value, server);
  if (step.method !== 'GET') await Bun.sleep(step.settle ?? (step.target.startsWith('/api/config/mcp/') ? 60 : 15));
  const after = look(server.dir);
  for (const [name, entry] of after) {
    // The stars of a catalog are saved a second after the answer.
    if (name === 'data/skills-github-meta.json' || same(before.get(name), entry)) continue;
    // Empty locks by which Blood servers on one profile take turns, as in scenes.ts. One with text in it counts.
    if (name.startsWith('data/turns/') && entry.text === '') continue;
    if (!isSettings(name) || entry.text === undefined) { seen.files[name] = calmText(describe(entry), server); continue; }
    const [was, now] = [before.get(name)?.text, entry.text].map((text) => { try { return settingsOf(text ?? '{}'); } catch { return 'broken'; } });
    if (was !== now) seen.files[name] = now as string;
  }
  for (const name of before.keys()) if (!after.has(name)) seen.files[name] = '<removed>';
  before.clear();
  for (const [name, entry] of after) before.set(name, entry);
  const log = await (await fetch(server.stub)).json() as { method: string; path: string; body: string; headers: Record<string, string> }[];
  // Both servers look after OpenCode on their own, at moments of their own.
  seen.sent = log.filter((item) => !/^\/api\/(info|health|event|location|plugin|project|session|session\/active|experimental\/automation)(\?|$)/.test(item.path) || item.method !== 'GET')
    // Agents and models are warmed in the background from the settings of OpenCode.
    .filter((item) => !(item.method === 'GET' && item.path === '/api/config') || /config-view|websearch/.test(step.target))
    // So is the place of every folder in use, and the lists the file addresses never read themselves.
    .filter((item) => !(item.method === 'GET' && item.path.startsWith('/api/debug/location')))
    .filter((item) => !(item.method === 'GET' && /^\/api\/(model|provider)(\?|$)/.test(item.path)) || !/^\/api\/config\/(agents|commands|snippets|mcp|plugins)/.test(step.target))
    // The skill list is refreshed in the background too.
    .filter((item) => step.target.includes('skill') || !item.path.startsWith('/api/skill'))
    .map((item) => `${item.method} ${item.path}${item.headers['x-opencode-directory'] ? ` in ${item.headers['x-opencode-directory']}` : ''}${item.body ? ` ${item.body.replace(/"nonce":"[^"]+"/, '"nonce":"<nonce>"')}` : ''}`).sort();
  return seen;
};
type Diff = { scene: string; step: number; request: string; what: string; old: string; now: string };
const inside = (a: Json | undefined, b: Json | undefined, at: string, add: (what: string, a: unknown, b: unknown) => void): void => {
  if (Bun.deepEquals(a, b, true)) return;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && (!Array.isArray(a) || a.length === (b as Json[]).length)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) inside((a as Record<string, Json>)[key], (b as Record<string, Json>)[key], `${at}.${key}`, add);
    return;
  }
  add(at, a, b);
};
const compare = (a: Seen, b: Seen, add: (what: string, old: unknown, now: unknown) => void) => {
  if (a.status !== b.status) { add('status', `${a.status} ${a.text.slice(0, 300)}`, `${b.status} ${b.text.slice(0, 300)}`); return; }
  const [x, y] = [parse(a.text), parse(b.text)];
  if (x !== undefined && y !== undefined) inside(x, y, 'answer', add);
  else if (a.text !== b.text && !(a.text.startsWith('<!DOCTYPE') && b.text.startsWith('<!DOCTYPE'))) add('answer', a.text.slice(0, 300), b.text.slice(0, 300));
  for (const name of new Set([...Object.keys(a.headers), ...Object.keys(b.headers)])) if (a.headers[name] !== b.headers[name]) add(`header ${name}`, a.headers[name], b.headers[name]);
  for (const name of new Set([...Object.keys(a.files), ...Object.keys(b.files)])) if (a.files[name] !== b.files[name]) add(`file ${name}`, a.files[name], b.files[name]);
  if (a.sent.join('\n') !== b.sent.join('\n')) add('asked OpenCode', a.sent.join(' | '), b.sent.join(' | '));
};
const pair = replay ? [other] : [old, other];
// Steps live in the scenes. A record holds only what was seen, a long text as its beginning and its hash.
const short = (value: unknown): unknown => (typeof value === 'string' ? (value.length > 4000 ? `${value.slice(0, 300)} ${createHash('sha256').update(value).digest('hex')}` : value)
  : Array.isArray(value) ? value.map(short) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, short(item)])) : value);
const mark = (step: Step) => createHash('sha256').update(JSON.stringify(step)).digest('hex').slice(0, 8);
type Saved = { mark: string; seen: Seen };
const kept = new Map((replay ? readFileSync(replay, 'utf8').trim().split('\n') : []).map((line) => { const row = JSON.parse(line) as { id: string; steps: Saved[] }; return [row.id, row.steps]; }));
await Bun.sleep(300);
const clean = new Map(pair.map((server) => [server.name, look(server.dir)]));
const settle = async () => { for (let turn = 0; turn < 20; turn += 1) { for (const server of pair) restore(server.dir, clean.get(server.name) as Map<string, Entry>); await Bun.sleep(5); if (pair.every((server) => { const now = look(server.dir); const want = clean.get(server.name) as Map<string, Entry>; return now.size === want.size && [...want].every(([name, entry]) => same(now.get(name), entry)); })) return; } };
const diffs: Diff[] = [];
const recorded: unknown[] = [];
let asked = 0;
const began = performance.now();
for (const scene of scenes.filter((item: Scene) => only.test(item.id))) {
  await settle();
  const before = await Promise.all(pair.map(async (server) => {
    for (const [name, text] of Object.entries(scene.files ?? {})) {
      const full = path.join(server.dir, name);
      if (text === null) { rmSync(full, { recursive: true, force: true }); continue; }
      if (name.endsWith('/')) { mkdirSync(full, { recursive: true }); continue; }
      mkdirSync(path.dirname(full), { recursive: true });
      if (text.startsWith('-> ')) { rmSync(full, { force: true }); symlinkSync(text.slice(3), full); } else writeFileSync(full, text, name.startsWith('data/') ? { mode: 0o600 } : {});
    }
    for (const [name, files] of Object.entries(scene.repos ?? {})) repo(server.dir, name, files);
    await fetch(server.stub, { method: 'PUT', body: JSON.stringify({ 'GET /api/plugin': { body: { location: { directory: '/p/project' }, data: [{ id: 'openchamber' }] } }, ...scene.opencode }) });
    if (scene.wait) await Bun.sleep(scene.wait);
    await fetch(server.stub);
    return look(server.dir);
  }));
  const play: unknown[] = [];
  for (const [i, step] of scene.steps.entries()) {
    const request = `${step.who && step.who !== 'owner' ? `[${step.who}] ` : ''}${step.method} ${step.target}${step.headers ? ` ${JSON.stringify(step.headers)}` : ''}${step.raw !== undefined ? ` raw ${step.raw}` : step.body !== undefined ? ` ${JSON.stringify(step.body)}` : ''}`;
    asked += 1;
    try {
      const seen = await Promise.all(pair.map((server, n) => ask(server, step, before[n] as Map<string, Entry>)));
      const saved = kept.get(scene.id)?.[i];
      if (replay && saved?.mark !== mark(step)) throw new Error('The scene changed since it was recorded');
      const [a, b] = (replay ? [saved?.seen, short(seen[0])] : seen) as [Seen, Seen];
      compare(a, b, (what, x, y) => diffs.push({ scene: scene.id, step: i, request: request.slice(0, 400), what, old: typeof x === 'string' ? x.slice(0, 600) : JSON.stringify(x)?.slice(0, 600) ?? 'nothing', now: typeof y === 'string' ? y.slice(0, 600) : JSON.stringify(y)?.slice(0, 600) ?? 'nothing' }));
      play.push({ mark: mark(step), seen: short(a) });
    } catch (error) { diffs.push({ scene: scene.id, step: i, request, what: 'no answer', old: '', now: String(error) }); }
  }
  recorded.push({ id: scene.id, steps: play });
}
await settle();
await world.stop(true);
writeFileSync(out, JSON.stringify(diffs, null, 1));
const record = option('--record');
if (record) writeFileSync(record, recorded.map((item) => JSON.stringify(item)).join('\n') + '\n');
const wrong = new Set(diffs.map((diff) => diff.scene));
console.log(`${asked} requests in ${scenes.filter((item) => only.test(item.id)).length} scenes, ${diffs.length} differences in ${wrong.size} scenes, ${Math.round(performance.now() - began)} ms`);
process.exit(asked === 0 ? 2 : diffs.length > 0 ? 1 : 0);
