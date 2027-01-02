// Runs scene files against two servers of a stand (see README / git-parity-notes/SPEC.md).
//   bun scenes/run.ts <state.json[,state2.json...]> <old,target> <out.json> [--only regexp] [--derived] [--walk N --seed S]
import { randomNames } from './random-names.ts';
import { spawn } from 'bun';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brief, calm, differences, parse, quietHeaders, walk, type Diff } from '../compare.ts';
import type { Server } from '../stand.ts';
import type { Canon, CanonEntry, Json, Scene, Step } from './types.ts';
import { clockEnv, clockMount } from '../clock.ts';

const HERE = path.dirname(import.meta.dir);
const SCENES = import.meta.dir;
const FIXED_DATE = '2026-01-02T03:04:05Z';
const GIT_WRAPPER = `#!/bin/sh\n[ -n "\${GIT_AUTHOR_DATE:-}" ] || export GIT_AUTHOR_DATE=${FIXED_DATE}\n[ -n "\${GIT_COMMITTER_DATE:-}" ] || export GIT_COMMITTER_DATE=${FIXED_DATE}\nexec /usr/lib/git-core/git "$@"\n`;
const HUB_SERVER_ID = 'parity-hub-server-01';
const BASE_ENV: Record<string, string> = {
  PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp',
  XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
  OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_SKIP_START: 'true', OPENCHAMBER_DOCKER: '1',
  OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
};
type State = { old: string; servers: Server[] };
type Stand = { index: number; state: State; old: Server; target: Server; pairLabel: string; tokens?: Tokens; targetTokens?: Tokens; events?: Events; dataBaseline?: Map<string, Map<string, string>>; fixtureInfo?: Map<string, FixtureInfo> };
type Tokens = { device: string; hub: string };
type FixtureInfo = { rebuild: boolean; patchFiles: string[]; cacheRoot: string };
type Route = { method: string; path: string; regex: RegExp; requests: number; answered: boolean };
type DiffRecord = { scene: string; step: number; request: string; name: string; old: Json; now: Json };
type SideReply = { status: number; headers: Record<string, string>; body: Json; text: boolean; raw: Json; error?: string };
type StepOutcome = { diffs: DiffRecord[]; old: SideReply; now: SideReply; requestOld: string; requestNow: string };
type SceneResult = { scene: Scene; steps: number; diffs: DiffRecord[]; minimized?: Scene };

// --- command line ---
const rawArgs = process.argv.slice(2);
const positional: string[] = [];
let only: RegExp | undefined;
let derived = false;
let walkCount = 0;
let seed = '1';
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i] as string;
  if (arg === '--only') { const value = rawArgs[i + 1]; if (!value) usage('--only needs a regexp'); try { only = new RegExp(value); } catch { usage('--only needs a valid regexp'); } i += 1; }
  else if (arg === '--derived') derived = true;
  else if (arg === '--walk') { walkCount = Number(rawArgs[i + 1]); if (!Number.isInteger(walkCount) || walkCount < 0) usage('--walk needs a count'); i += 1; }
  else if (arg === '--seed') { seed = rawArgs[i + 1] ?? '1'; i += 1; }
  else if (arg.startsWith('--')) usage(`unknown option ${arg}`);
  else positional.push(arg);
}
function usage(message?: string): never {
  if (message) console.error(`run: ${message}`);
  console.error('Usage: bun scenes/run.ts <state.json[,state2.json...]> <old,target> <out.json> [--only regexp] [--derived] [--walk N --seed S]');
  process.exit(2);
}
if (positional.length !== 3) usage();
const [stateList, pairArg, outPath] = positional as [string, string, string];
const pairNames = pairArg.split(',', 2);
if (pairNames.length !== 2 || !pairNames[0] || !pairNames[1]) usage('<old,target> needs two server names');

// Scratch directory for the git wrapper used by every sandbox invocation.
const scratch = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), 'parity-scenes-'));
const wrapperPath = path.join(scratch, 'git');
const emptyHome = path.join(scratch, 'home');
mkdirSync(emptyHome);
writeFileSync(wrapperPath, GIT_WRAPPER, { mode: 0o755 });
const cleanupScratch = () => { try { rmSync(scratch, { recursive: true, force: true }); } catch { /* gone */ } };

// --- scenes and canon ---
const moduleScenes: Scene[] = [];
const canon: Canon = {};
for (const file of readdirSync(SCENES).filter((name) => /^git-.*\.ts$/.test(name)).sort()) {
  const mod = await import(path.join(SCENES, file)) as { scenes?: Scene[]; canon?: Canon };
  if (Array.isArray(mod.scenes)) moduleScenes.push(...mod.scenes);
  if (mod.canon && typeof mod.canon === 'object') for (const [key, entry] of Object.entries(mod.canon)) {
    if (Object.hasOwn(canon, key)) console.error(`run: warning: ${key} appears in more than one canon; keeping the last`);
    canon[key] = entry;
  }
}
const baseScenes = new Map<string, Scene>();
for (const scene of moduleScenes) {
  if (!/^[A-Za-z0-9._-]+$/.test(scene.id)) throw new Error(`scene id must be a plain name: ${scene.id}`);
  if (baseScenes.has(scene.id)) throw new Error(`duplicate scene id ${scene.id}`);
  baseScenes.set(scene.id, scene);
}

// --- addresses and coverage ---
const routesPath = path.join(HERE, '..', 'lab', 'routes', 'old-server.tsv');
const routes: Route[] = readFileSync(routesPath, 'utf8').split('\n').slice(1).filter((line) => line.startsWith('04 ')).map((line) => {
  const parts = line.split('\t');
  const method = (parts[1] ?? '').toUpperCase();
  const routePath = parts[2] ?? '';
  const pattern = routePath.split('{}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+');
  return { method, path: routePath, regex: new RegExp(`^${pattern}$`), requests: 0, answered: false };
});
const matchRoute = (method: string, pathname: string): Route | undefined => routes.find((route) => route.method === method && route.regex.test(pathname));

// --- derived scenes from canon ---
const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const expandDefaults = (step: Step, scene: Scene, vars: Record<string, string>): Step => ({ ...step, query: step.query ? { ...step.query } : undefined, body: step.body === undefined ? undefined : cloneJson(step.body), headers: step.headers ? { ...step.headers } : undefined });
const templateText = (text: string, vars: Record<string, string>): string => text.replace(/\{\{([A-Za-z0-9_.-]+)\}\}/g, (all, name: string) => Object.hasOwn(vars, name) ? vars[name] as string : all);
const templateJson = (value: Json, vars: Record<string, string>): Json => {
  if (typeof value === 'string') return templateText(value, vars);
  if (Array.isArray(value)) return value.map((item) => templateJson(item, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, templateJson(item, vars)]));
  return value;
};
const canonVars = (scene: Scene): Record<string, string> => ({ repo: `/p/s/${scene.id}/repo`, root: `/p/s/${scene.id}`, remote: `/p/s/${scene.id}/remote.git` });
const resolveCanonPath = (routePath: string, entry: CanonEntry): string => {
  if (!routePath.includes('{}')) return routePath;
  const before = entry.before ?? [];
  const keepKeys = before.flatMap((step) => Object.keys(step.keep ?? {}));
  const idKey = keepKeys.find((key) => key === 'id') ?? keepKeys.find((key) => /id$/i.test(key)) ?? keepKeys[0];
  if (idKey) return routePath.replaceAll('{}', `{{${idKey}}}`);
  // Profiles in the canon keep their id in the request body of a setup step (or the request itself).
  let value: string | undefined;
  for (const step of [...before].reverse()) {
    if (step.body && typeof step.body === 'object' && !Array.isArray(step.body)) {
      const id = (step.body as Record<string, Json>).id;
      if (typeof id === 'string' && id) { value = id; break; }
    }
  }
  if (!value && entry.body && typeof entry.body === 'object' && !Array.isArray(entry.body)) {
    const id = (entry.body as Record<string, Json>).id;
    if (typeof id === 'string' && id) value = id;
  }
  return value ? routePath.replaceAll('{}', value) : routePath;
};
const canonStepFrom = (key: string, entry: CanonEntry): Step => {
  const space = key.indexOf(' ');
  const method = space > 0 ? key.slice(0, space).toUpperCase() : 'GET';
  const routePath = resolveCanonPath(space > 0 ? key.slice(space + 1) : key, entry);
  const query: Record<string, string> = { directory: '{{repo}}', ...(entry.query ?? {}) };
  const step: Step = { method, path: routePath, query };
  if (entry.body !== undefined) step.body = cloneJson(entry.body);
  return step;
};
const slugPart = (text: string, max = 18) => text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, max) || 'x';
const deriveFieldVariants = (value: Json, keyName: string): { label: string; value: Json }[] => {
  const lower = keyName.toLowerCase();
  const isPath = /(dir|path|root|folder|repo|worktree|file|dest|source|snapshot)/.test(lower)
    || (typeof value === 'string' && (value.includes('{{repo}}') || value.includes('{{root}}') || value.startsWith('/p/') || value.startsWith('{{')));
  const out: { label: string; value: Json }[] = [
    { label: 'missing', value: undefined as unknown as Json },
    { label: 'null', value: null },
    { label: 'number', value: 1 },
    { label: 'true', value: true },
    { label: 'empty-array', value: [] },
    { label: 'empty-object', value: {} },
    { label: 'empty-string', value: '' },
    { label: 'space', value: ' ' },
  ];
  if (isPath) {
    out.push(
      { label: 'path-relative', value: 'relative/path' },
      { label: 'path-parent', value: '../x' },
      { label: 'path-outside', value: '/etc' },
      { label: 'path-missing', value: '{{root}}/missing' },
      { label: 'path-not-repo', value: '/p/project' },
      { label: 'path-file', value: '/p/project/opencode.json' },
    );
  } else if (typeof value === 'string' || value === undefined) {
    out.push(
      { label: 'string-upload-pack', value: '--upload-pack=x' },
      { label: 'string-dash', value: '-x' },
      { label: 'string-long', value: 'a'.repeat(300) },
      { label: 'string-cyrillic', value: 'кирилиця' },
      { label: 'string-newline', value: 'line1\nline2' },
    );
  }
  if (typeof value === 'number' || (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim()))) {
    const asString = typeof value === 'string';
    out.push(
      { label: 'num-minus-one', value: asString ? '-1' : -1 }, { label: 'num-zero', value: asString ? '0' : 0 },
      { label: 'num-fraction', value: asString ? '1.5' : 1.5 }, { label: 'num-big', value: asString ? '1000000000' : 1e9 },
      { label: 'num-string', value: asString ? '5' : '5' },
    );
  }
  if (Array.isArray(value)) {
    out.push({ label: 'array-one', value: [1] }, { label: 'array-missing', value: ['missing'] });
    if (value.some((item) => typeof item === 'string' && (item.includes('{{') || item.startsWith('/')))) {
      for (const [label, variant] of [
        ['array-path-outside', '/etc'], ['array-path-missing', '{{root}}/missing'], ['array-path-not-repo', '/p/project'],
      ] as [string, string][]) out.push({ label, value: [variant] });
    }
  }
  return out;
};
const bodyPaths = (body: Json, prefix: string[] = []): string[][] => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  const out: string[][] = [];
  for (const [key, value] of Object.entries(body)) {
    out.push([...prefix, key]);
    if (value && typeof value === 'object' && !Array.isArray(value)) out.push(...bodyPaths(value, [...prefix, key]));
  }
  return out;
};
const getAt = (root: Json, at: string[]): { parent: Json; key: string; value: Json | undefined } | undefined => {
  let current: Json = root;
  for (let i = 0; i < at.length - 1; i += 1) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as Record<string, Json>)[at[i] as string] as Json;
  }
  if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
  const key = at[at.length - 1] as string;
  const record = current as Record<string, Json>;
  return { parent: current, key, value: Object.hasOwn(record, key) ? record[key] as Json : undefined };
};
const mutateAt = (root: Json, at: string[], mode: 'delete' | 'set', value?: Json): Json => {
  const copy = cloneJson(root);
  const found = getAt(copy, at);
  if (!found) return copy;
  const record = found.parent as Record<string, Json>;
  if (mode === 'delete') delete record[found.key];
  else record[found.key] = value as Json;
  return copy;
};
function makeDerivedScenes(): Scene[] {
  const out: Scene[] = [];
  let serial = 0;
  const add = (entry: CanonEntry, key: string, variant: string, step: Step, open: false | undefined = undefined) => {
    serial += 1;
    const space = key.indexOf(' ');
    const method = space > 0 ? key.slice(0, space).toUpperCase() : 'GET';
    const routePath = space > 0 ? key.slice(space + 1) : key;
    const id = `d${serial}_${slugPart(method + routePath, 26)}_${slugPart(variant, 26)}`;
    const scene: Scene = { id, repo: entry.repo, steps: [...(entry.before ? cloneJson(entry.before) : []), step] };
    if (open === false) scene.open = false;
    out.push(scene);
  };
  for (const [key, entry] of Object.entries(canon)) {
    const base = canonStepFrom(key, entry);
    const query = base.query ?? {};
    const queryFields = Object.keys(query);
    const body = entry.body;
    // Query fields.
    for (const field of queryFields) {
      for (const variant of deriveFieldVariants(query[field] as Json, field)) {
        const nextQuery = { ...query };
        if (variant.label === 'missing') delete nextQuery[field];
        else nextQuery[field] = typeof variant.value === 'string' ? variant.value : JSON.stringify(variant.value ?? null);
        add(entry, key, `q-${field}-${variant.label}`, { ...base, query: nextQuery });
      }
    }
    // Body fields.
    if (body !== undefined && body && typeof body === 'object' && !Array.isArray(body)) {
      for (const at of bodyPaths(body)) {
        const found = getAt(body, at);
        if (!found) continue;
        for (const variant of deriveFieldVariants(found.value as Json, at[at.length - 1] as string)) {
          const nextBody = mutateAt(body, at, variant.label === 'missing' ? 'delete' : 'set', variant.value);
          add(entry, key, `b-${at.join('-')}-${variant.label}`, { ...base, body: nextBody });
        }
      }
      add(entry, key, 'b-extra-field', { ...base, body: { ...cloneJson(body) as Record<string, Json>, parityUnknown: 1 } });
      const bodyText = JSON.stringify(body);
      add(entry, key, 'body-null', { ...base, body: null });
      add(entry, key, 'body-array', { ...base, body: [] });
      add(entry, key, 'body-string', { ...base, body: 'x' });
      add(entry, key, 'body-cut', { ...base, raw: bodyText.slice(0, -1), type: 'application/json' });
      add(entry, key, 'body-no-type', { ...base, raw: bodyText });
      add(entry, key, 'body-empty', { ...base, raw: '', type: 'application/json' });
      add(entry, key, 'q-extra-field', { ...base, query: { ...query, parityUnknown: '1' } });
    } else if (queryFields.length > 0) {
      add(entry, key, 'q-extra-field', { ...base, query: { ...query, parityUnknown: '1' } });
    }
    // Caller identities, open:false and wrong method.
    for (const who of ['none', 'device', 'hub'] as const) add(entry, key, `who-${who}`, { ...base, who });
    add(entry, key, 'open-false', base, false);
    const concretePath = (base.path ?? '/').split('?')[0] ?? '/';
    const methods = new Set(routes.filter((route) => route.regex.test(concretePath)).map((route) => route.method));
    const wrong = ['PATCH', 'PUT', 'DELETE', 'POST', 'GET', 'HEAD'].find((method) => !methods.has(method) && method !== base.method) ?? 'PATCH';
    add(entry, key, `wrong-method-${wrong}`, { ...base, method: wrong });
  }
  return out;
}

// --- walks ---
function makeRng(text: string): () => number {
  let seedValue = 2166136261;
  for (const char of text) { seedValue ^= char.charCodeAt(0); seedValue = Math.imul(seedValue, 16777619); }
  let state = seedValue >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeWalkScenes(count: number, seedText: string): Scene[] {
  const pools = new Map<string, Step[]>();
  const push = (repo: string, step: Step) => {
    const list = pools.get(repo) ?? [];
    list.push(cloneJson(step));
    pools.set(repo, list);
  };
  for (const [key, entry] of Object.entries(canon)) {
    for (const step of entry.before ?? []) push(entry.repo, step);
    push(entry.repo, canonStepFrom(key, entry));
  }
  for (const scene of baseScenes.values()) for (const step of scene.steps) push(scene.repo, step);
  const fixtures = [...pools.keys()].filter((repo) => (pools.get(repo)?.length ?? 0) > 0).sort();
  if (fixtures.length === 0 || count <= 0) return [];
  const random = makeRng(seedText);
  const out: Scene[] = [];
  for (let i = 0; i < count; i += 1) {
    const repo = fixtures[Math.floor(random() * fixtures.length) % fixtures.length] as string;
    const pool = pools.get(repo) as Step[];
    const length = 3 + Math.floor(random() * 6);
    const steps: Step[] = [];
    for (let j = 0; j < length; j += 1) steps.push(cloneJson(pool[Math.floor(random() * pool.length) % pool.length] as Step));
    out.push({ id: `w_${slugPart(seedText, 10)}_${i}_${slugPart(repo, 14)}`, repo, steps });
  }
  return out;
}

const allScenes: Scene[] = [...baseScenes.values()];
if (derived) allScenes.push(...makeDerivedScenes());
if (walkCount > 0) allScenes.push(...makeWalkScenes(walkCount, seed));
const selectedScenes = allScenes.filter((scene) => {
  if (!only) return true;
  if (only.test(scene.id)) return true;
  return scene.steps.some((step) => only!.test(`${step.method ?? ''} ${step.path ?? ''}`));
});
if (selectedScenes.length === 0) {
  console.error('run: no scenes selected, nothing compared');
  cleanupScratch();
  process.exit(2);
}

// --- state reading and stand setup ---
const statePaths = stateList.split(',').map((item) => item.trim()).filter(Boolean);
const stands: Stand[] = [];
for (const [index, statePath] of statePaths.entries()) {
  let state: State;
  try { state = JSON.parse(readFileSync(statePath, 'utf8')) as State; } catch (error) { console.error(`run: cannot read ${statePath}: ${String(error)}`); cleanupScratch(); process.exit(2); }
  const old = state.servers?.find((server) => server.name === pairNames[0]);
  const target = state.servers?.find((server) => server.name === pairNames[1]);
  if (!old || !target || old.dir === target.dir) { console.error(`run: ${statePath} has no ${pairArg}`); cleanupScratch(); process.exit(2); }
  stands.push({ index, state, old, target, pairLabel: pairArg });
}
if (stands.length === 0) { console.error('run: no stands'); cleanupScratch(); process.exit(2); }

// --- sandbox helpers ---
const fixturesScript = path.join(SCENES, 'fixtures.sh');
const snapshotScript = path.join(SCENES, 'snapshot.sh');
const hostSceneRoot = (server: Server, sceneId: string) => path.join(server.dir, 's', sceneId);
const pSceneRoot = (sceneId: string) => `/p/s/${sceneId}`;

type BwrapOptions = { cwd?: string; shell?: string; args?: string[]; timeoutMs?: number; env?: Record<string, string> };
const runBwrap = async (server: Server, options: BwrapOptions): Promise<{ code: number; stdout: string; stderr: string }> => {
  const env = { ...BASE_ENV, ...clockEnv(), ...(options.env ?? {}) };
  const cmd = options.shell !== undefined
    ? ['/bin/sh', '-c', options.shell]
    : ['/bin/sh', ...(options.args ?? [])];
  const bwrapArgs = [
    'bwrap', '--die-with-parent', '--tmpfs', '/',
    '--ro-bind', '/usr', '/usr', '--ro-bind', wrapperPath, '/usr/bin/git',
    '--ro-bind', '/etc', '/etc',
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]),
    '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', ...clockMount(),
    '--ro-bind', HERE, HERE,
    '--bind', server.dir, '/p', '--chdir', options.cwd ?? '/p', '--clearenv',
    ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]),
    ...cmd,
  ];
  const proc = spawn(bwrapArgs, { env: { PATH: process.env.PATH ?? '/usr/bin:/bin' }, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; proc.kill('SIGKILL'); }, options.timeoutMs ?? 60_000);
  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout as ReadableStream).text(),
      new Response(proc.stderr as ReadableStream).text(),
      proc.exited,
    ]);
    return { code: timedOut ? 124 : code, stdout, stderr: timedOut ? `${stderr}\nrun: timeout` : stderr };
  } finally { clearTimeout(timer); }
};

// --- fixture preparation ---
const scanGitConfigs = (rootHost: string, cacheRoot: string, name: string): { rebuild: boolean; patchFiles: string[] } => {
  let rebuild = false;
  const patchFiles: string[] = [];
  const netPattern = new RegExp(`/s/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`);
  const visitDir = (dirHost: string, rel: string) => {
    let entries;
    try { entries = readdirSync(dirHost, { withFileTypes: true }); } catch { return; }
    // Bare repository: skip internals except its config next to HEAD.
    const names = new Set(entries.map((entry) => entry.name));
    if (names.has('HEAD') && names.has('objects') && names.has('config')) {
      const cfg = path.join(dirHost, 'config');
      try {
        const text = readFileSync(cfg, 'utf8');
        if (netPattern.test(text)) rebuild = true;
        if (text.includes(cacheRoot)) patchFiles.push(`${rel}/config`);
      } catch { /* bare without config */ }
      return;
    }
    for (const entry of entries) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      const hostPath = path.join(dirHost, entry.name);
      if (entry.name === '.git') {
        if (!entry.isDirectory()) { rebuild = true; continue; }
        if (existsSync(path.join(hostPath, 'worktrees'))) rebuild = true;
        const config = path.join(hostPath, 'config');
        try {
          const text = readFileSync(config, 'utf8');
          if (netPattern.test(text)) rebuild = true;
          if (text.includes(cacheRoot)) patchFiles.push(`${relPath}/config`);
        } catch { /* no config */ }
        const modules = path.join(hostPath, 'modules');
        if (existsSync(modules)) {
          try {
            for (const module of readdirSync(modules, { withFileTypes: true })) {
              if (!module.isDirectory()) continue;
              const cfg = path.join(modules, module.name, 'config');
              try {
                const text = readFileSync(cfg, 'utf8');
                if (netPattern.test(text)) rebuild = true;
                if (text.includes(cacheRoot)) patchFiles.push(`${relPath}/modules/${module.name}/config`);
              } catch { /* none */ }
            }
          } catch { /* none */ }
        }
        continue;
      }
      if (entry.isDirectory()) { visitDir(hostPath, relPath); continue; }
      if (!entry.isFile()) continue;
      // Small working files that embed the build path would break when copied.
      try {
        const size = statSync(hostPath).size;
        if (size < 200_000) {
          const text = readFileSync(hostPath, 'utf8');
          if (text.includes(cacheRoot) || netPattern.test(text)) rebuild = true;
        }
      } catch { /* binary */ }
    }
  };
  try { visitDir(rootHost, ''); } catch { /* missing */ }
  return { rebuild, patchFiles: [...new Set(patchFiles)] };
};
const infoForFixture = async (stand: Stand, server: Server, name: string): Promise<FixtureInfo> => {
  stand.fixtureInfo ??= new Map();
  const key = `${server.dir}\0${name}`;
  const cached = stand.fixtureInfo.get(key);
  if (cached) return cached;
  const cacheRoot = `/p/s/.fixtures/${name}`;
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  if (!existsSync(cacheHost)) {
    mkdirSync(path.join(server.dir, 's', '.fixtures'), { recursive: true });
    const built = await runBwrap(server, { cwd: '/p', args: [fixturesScript, name, cacheRoot], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} on ${server.name} failed (${built.code}): ${built.stderr || built.stdout}`);
  }
  const scan = scanGitConfigs(cacheHost, cacheRoot, name);
  const info: FixtureInfo = { rebuild: scan.rebuild, patchFiles: scan.patchFiles, cacheRoot };
  stand.fixtureInfo.set(key, info);
  return info;
};
const prepareFixture = async (stand: Stand, server: Server, name: string, sceneId: string): Promise<void> => {
  const info = await infoForFixture(stand, server, name);
  const sceneHost = hostSceneRoot(server, sceneId);
  mkdirSync(path.dirname(sceneHost), { recursive: true });
  if (existsSync(sceneHost)) rmSync(sceneHost, { recursive: true, force: true });
  if (info.rebuild) {
    const built = await runBwrap(server, { cwd: '/p', args: [fixturesScript, name, pSceneRoot(sceneId)], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} on ${server.name} failed (${built.code}): ${built.stderr || built.stdout}`);
    return;
  }
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  const proc = spawn(['/bin/cp', '-a', cacheHost, sceneHost], { stdout: 'pipe', stderr: 'pipe' });
  const [stderr, code] = await Promise.all([new Response(proc.stderr as ReadableStream).text(), proc.exited]);
  if (code !== 0) throw new Error(`copy fixture ${name} on ${server.name} failed: ${stderr}`);
  const oldRoot = info.cacheRoot;
  const newRoot = pSceneRoot(sceneId);
  for (const rel of info.patchFiles) {
    const file = path.join(sceneHost, rel);
    try {
      const text = readFileSync(file, 'utf8');
      if (text.includes(oldRoot)) writeFileSync(file, text.split(oldRoot).join(newRoot));
    } catch { /* gone */ }
  }
};

// --- tokens, event stream, stand-in log, data files ---
const sleep = (ms: number) => Bun.sleep(ms);
async function mintTokens(server: Server): Promise<Tokens> {
  const mint = async (body: Record<string, unknown>, what: string): Promise<string> => {
    const response = await fetch(`${server.url}/api/client-auth/clients`, {
      method: 'POST',
      headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (response.status !== 201) throw new Error(`${what} token on ${server.name}: ${response.status} ${text.slice(0, 160)}`);
    const created = JSON.parse(text) as { token?: unknown };
    if (typeof created.token !== 'string' || !created.token.startsWith('oc_client_')) throw new Error(`${what} token on ${server.name}: no token`);
    return created.token;
  };
  const device = await mint({ label: 'parity-device', clientKind: 'mobile', dedupeKey: 'parity-device' }, 'device');
  let hub: string;
  try { hub = await mint({ label: 'parity-hub', clientKind: 'hub', hubServerId: HUB_SERVER_ID }, 'hub'); }
  catch { hub = `oc_client_${'A'.repeat(43)}`; }
  return { device, hub };
}
type EventItem = { seq: number; value: Json };
class Events {
  events: EventItem[] = [];
  private seq = 0;
  private abort = new AbortController();
  private readyPromise: Promise<void>;
  private resolveReady!: () => void;
  private stopped = false;
  constructor(private server: Server) {
    this.readyPromise = new Promise((resolve) => { this.resolveReady = resolve; });
    void this.connect();
  }
  async connect() {
    while (!this.stopped) {
      try {
        const response = await fetch(`${this.server.url}/api/openchamber/events`, {
          headers: { cookie: this.server.cookie, accept: 'text/event-stream', origin: this.server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'identity' },
          signal: this.abort.signal,
        });
        if (!response.ok || !response.body) throw new Error(`events ${response.status}`);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let sawReady = false;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let cut = buffer.indexOf('\n\n');
          while (cut >= 0) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            cut = buffer.indexOf('\n\n');
            const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
            if (!data) continue;
            let value: Json;
            try { value = JSON.parse(data) as Json; } catch { continue; }
            const type = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Json>).type : undefined;
            if (type === 'openchamber:event-stream-ready') { if (!sawReady) { sawReady = true; this.resolveReady(); } continue; }
            if (type === 'openchamber:heartbeat') continue;
            // The only event git routes publish is worktree topology; everything else is another group's background.
            if (type !== 'openchamber:worktree-changed') continue;
            this.seq += 1;
            this.events.push({ seq: this.seq, value });
          }
        }
      } catch {
        if (this.stopped) break;
        await sleep(200);
      }
      if (!this.stopped) await sleep(150);
    }
  }
  async ready() {
    await Promise.race([this.readyPromise, sleep(3000)]);
  }
  stop() {
    this.stopped = true;
    try { this.abort.abort(); } catch { /* gone */ }
  }
}
async function drainStub(server: Server): Promise<Array<Record<string, Json>>> {
  if (!server.stub) return [];
  try {
    const response = await fetch(server.stub);
    if (!response.ok) return [];
    const value = await response.json() as unknown;
    return Array.isArray(value) ? value as Array<Record<string, Json>> : [];
  } catch { return []; }
}

const uuidPattern = /[0-9a-f]{8}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{12}/gi;
// A working-tree range revision carries inode and times, which differ between the two copies of one fixture.
const rangeRevisionPattern = /^([0-9a-f]{7,64}):(\d+):\d+:\d+:(\d+):\d+$/;
// Old integration creates its temp worktree with mkdtemp; each server copy needs a fresh temp name.
const integrateTempPattern = /oc-integrate-[A-Za-z0-9]{6}(?![A-Za-z0-9])/g;
// A server can embed its clock in a label or message, not only return a bare date.
const embeddedIsoPattern = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g;
const calmIso = (token: string) => {
  const time = Date.parse(token);
  return Number.isFinite(time) && Math.abs(time - Date.now()) < 86_400_000 ? '<now iso>' : token;
};
// Opaque ids whose value legitimately differs between the two fixture copies: repository ids come from
// the copy's inode, fingerprints and config revisions hash the per-server loopback port, and some ids are random.
// Listed once here; every occurrence is mapped to <id N> per scene and per server in first-seen order, so
// repeated use of one id still matches and a changed id still differs. Loopback ports are folded to <port>.
const OPAQUE_ID_FIELDS = new Set([
  'repositoryId', 'worktreeId', 'fingerprint', 'configRevision', 'endpointFingerprint', 'targetFingerprints',
  'expectedFingerprint', 'credentialId', 'candidateId', 'ino',
]);
type SceneIds = Map<string, string> & { secret?: string };
const loopbackPortPattern = /((?:127\.0\.0\.1|localhost|\[::1\])):\d+/g;
const repoTokenPattern = /\brepo_[A-Za-z0-9_-]{43}\b/g;
const makeSceneIds = (server: Server): SceneIds => {
  const ids = new Map() as SceneIds;
  try {
    const endpoint = JSON.parse(readFileSync(path.join(server.dir, 'data', 'git-credential-endpoint.json'), 'utf8')) as { secret?: unknown };
    if (typeof endpoint.secret === 'string' && endpoint.secret) ids.secret = endpoint.secret;
  } catch { /* server without the helper endpoint */ }
  return ids;
};
const opaqueLabel = (ids: SceneIds, raw: string): string => {
  const key = raw.toLowerCase();
  let label = ids.get(key);
  if (!label) {
    label = `<id ${ids.size + 1}>`;
    ids.set(key, label);
  }
  return label;
};
// Random ids in git responses and files are UUIDs; clocks/urls/pids are handled by compare.ts calm.
const normalizeStringExtra = (text: string, ids?: SceneIds, field?: string): string => {
  if (ids && field && OPAQUE_ID_FIELDS.has(field) && text) return opaqueLabel(ids, text);
  let value = text;
  if (ids?.secret) value = value.split(ids.secret).join('<secret>');
  value = value.replace(rangeRevisionPattern, '$1:$2:<time>:$3:<inode>');
  // A saved login names its server, and with it the port of this stand.
  value = value.replace(/ocgit:v2:https:[A-Za-z0-9:_-]+|identity-\d{13}-[a-z0-9]+/g, (token) => (ids ? opaqueLabel(ids, token) : '<login>'));
  value = value.replace(repoTokenPattern, (token) => (ids ? opaqueLabel(ids, token) : '<repo>'));
  value = value.replace(uuidPattern, (token) => (ids ? opaqueLabel(ids, token) : '<uuid>'));
  value = value.replace(randomNames, '<random-name>');
  value = value.replace(integrateTempPattern, 'oc-integrate-<tmp>');
  value = value.replace(embeddedIsoPattern, calmIso);
  value = value.replace(/<br> &nbsp; &nbsp;at [^<]*(?=<br>|<\/pre>)/g, '');
  return ids ? value.replace(loopbackPortPattern, '$1:<port>') : value;
};
const normalizeJsonExtra = (value: Json, ids?: SceneIds, field?: string): Json => {
  if (typeof value === 'string') return normalizeStringExtra(value, ids, field);
  if (typeof value === 'number') {
    if (ids && field && OPAQUE_ID_FIELDS.has(field)) return opaqueLabel(ids, String(value));
    if (field && /At$/.test(field) && Math.abs(value - Date.now()) < 400 * 86_400_000) return '<now ms>';
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => normalizeJsonExtra(item, ids, field));
  if (value && typeof value === 'object') {
    const out: Record<string, Json> = {};
    // The hash of an archive commit covers the time in its message. The snapshot compares the commit itself.
    const archive = typeof value.ref === 'string' && value.ref.startsWith('refs/openchamber/archive/');
    for (const [key, item] of Object.entries(value)) {
      if (archive && key === 'commit') { out[key] = '<archive commit>'; continue; }
      const normalizedKey = normalizeStringExtra(key, ids);
      out[normalizedKey] = normalizeJsonExtra(item, ids, key);
    }
    return out;
  }
  return value;
};
const normalizeValue = (value: Json, server: Server, ids?: SceneIds): Json => normalizeJsonExtra(calm(value, server), ids);
// Token ids and hashes are minted per server; sort the client list and blank those fields, keep timestamps/transport.
const normalizeDataValue = (name: string, value: Json, server: Server, ids?: SceneIds): Json => {
  const normalized = normalizeValue(value, server, ids);
  if (name !== 'remote-clients.json' || !normalized || typeof normalized !== 'object' || Array.isArray(normalized)) return normalized;
  const clients = (normalized as Record<string, Json>).clients;
  if (!Array.isArray(clients)) return normalized;
  const mapped = clients.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const client = { ...(item as Record<string, Json>) };
    if (typeof client.id === 'string' && /^[0-9a-f]{24}$/i.test(client.id)) client.id = '<client-id>';
    if (typeof client.tokenHash === 'string' && /^[0-9a-f]{64}$/i.test(client.tokenHash)) client.tokenHash = '<token-hash>';
    return client;
  });
  mapped.sort((a, b) => {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return 0;
    if (!b || typeof b !== 'object' || Array.isArray(b)) return 0;
    const left = `${String((a as Record<string, Json>).label ?? '')}\0${String((a as Record<string, Json>).dedupeKey ?? '')}`;
    const right = `${String((b as Record<string, Json>).label ?? '')}\0${String((b as Record<string, Json>).dedupeKey ?? '')}`;
    return left.localeCompare(right);
  });
  return { ...(normalized as Record<string, Json>), clients: mapped };
};
const normalizeText = (text: string, server: Server, ids?: SceneIds): string => normalizeStringExtra(calm(text, server) as string, ids);
const normalizeHeaders = (headers: Headers, server: Server, ids?: SceneIds): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [name, value] of headers) {
    if (name.toLowerCase() in quietHeaders) continue;
    // ETag is a content digest in a server-specific format; the body itself is compared.
    out[name.toLowerCase()] = name.toLowerCase() === 'etag' ? '<etag>' : normalizeText(value, server, ids);
  }
  return out;
};
const parseBody = (text: string, server: Server, ids?: SceneIds): { value: Json; text: boolean; raw: Json } => {
  const parsed = parse(text);
  const raw = parsed.value;
  return { value: normalizeValue(parsed.value, server, ids), text: parsed.text, raw };
};

// --- request execution ---
type BuiltRequest = { method: string; target: string; headers: Record<string, string>; body?: string; description: string };
const expandStep = (step: Step, vars: Record<string, string>): Step => {
  const out: Step = { ...step };
  if (step.method !== undefined) out.method = step.method;
  if (step.path !== undefined) out.path = templateText(step.path, vars);
  if (step.query !== undefined) out.query = Object.fromEntries(Object.entries(step.query).map(([key, value]) => [templateText(key, vars), templateText(value, vars)]));
  if (step.body !== undefined) out.body = templateJson(step.body, vars);
  if (step.raw !== undefined) out.raw = templateText(step.raw, vars);
  if (step.type !== undefined) out.type = templateText(step.type, vars);
  if (step.headers !== undefined) out.headers = Object.fromEntries(Object.entries(step.headers).map(([key, value]) => [key, templateText(value, vars)]));
  if (step.sh !== undefined) out.sh = templateText(step.sh, vars);
  if (step.keep !== undefined) out.keep = { ...step.keep };
  if (step.until !== undefined) out.until = cloneJson(step.until);
  return out;
};
const buildRequest = (server: Server, tokens: Tokens, step: Step): BuiltRequest => {
  const method = (step.method ?? 'GET').toUpperCase();
  let pathname = step.path ?? '/';
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  if (step.query && Object.keys(step.query).length > 0) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(step.query)) params.append(key, value);
    pathname += `${pathname.includes('?') ? '&' : '?'}${params.toString()}`;
  }
  const headers: Record<string, string> = {
    'accept-encoding': 'identity', origin: server.url, 'sec-fetch-site': 'same-origin',
  };
  const custom = { ...(step.headers ?? {}) };
  let customCookie = '';
  let customAuth: string | undefined;
  for (const [key, value] of Object.entries(custom)) {
    const lower = key.toLowerCase();
    if (lower === 'cookie') { customCookie = customCookie ? `${customCookie}; ${value}` : value; continue; }
    if (lower === 'authorization') { customAuth = value; continue; }
    headers[lower] = value;
  }
  const who = step.who ?? 'owner';
  if (who === 'owner') {
    headers.cookie = customCookie ? `${server.cookie}; ${customCookie}` : server.cookie;
    if (customAuth !== undefined) headers.authorization = customAuth;
  } else if (who === 'device') {
    headers.authorization = `Bearer ${tokens.device}`;
    if (customCookie) headers.cookie = customCookie;
  } else if (who === 'hub') {
    headers.authorization = `Bearer ${tokens.hub}`;
    if (customCookie) headers.cookie = customCookie;
  } else {
    if (customCookie) headers.cookie = customCookie;
    if (customAuth !== undefined) headers.authorization = customAuth;
  }
  const hasType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
  let body: string | undefined;
  if (step.raw !== undefined) body = step.raw;
  else if (step.body !== undefined) body = JSON.stringify(step.body);
  if (step.type !== undefined) headers['content-type'] = step.type;
  else if (step.body !== undefined && !hasType) headers['content-type'] = 'application/json';
  const description = `${method} ${pathname}${who === 'owner' ? '' : ` as ${who}`}${body !== undefined ? ` ${body.length > 240 ? `${body.slice(0, 240)}…` : body}` : ''}`;
  return { method, target: pathname, headers, body, description };
};
// Generated scenes do not know that a worktree is finished in the background after the answer.
const settled = async (server: Server, built: { method: string; target: string }, reply: SideReply): Promise<void> => {
  const folder = reply.raw && typeof reply.raw === 'object' && !Array.isArray(reply.raw) ? reply.raw.path : undefined;
  if (built.method !== 'POST' || reply.status !== 200 || typeof folder !== 'string' || !/^\/api\/git\/worktrees(\?|$)/.test(built.target)) return;
  for (let i = 0; i < 100; i += 1) {
    const answer = await fetch(`${server.url}/api/git/worktrees/bootstrap-status?directory=${encodeURIComponent(folder)}`, { headers: { cookie: server.cookie } }).then((item) => item.json() as Promise<{ status?: string }>, () => null);
    if (answer?.status !== 'pending') break;
    await sleep(50);
  }
  await sleep(150);
};

const sendRequest = async (server: Server, built: BuiltRequest, ids?: SceneIds): Promise<SideReply> => {
  try {
    const response = await fetch(server.url + built.target, {
      method: built.method, headers: built.headers, body: built.body, redirect: 'manual',
      signal: AbortSignal.timeout(25_000),
    });
    const text = await response.text();
    const parsed = parseBody(text, server, ids);
    return { status: response.status, headers: normalizeHeaders(response.headers, server, ids), body: parsed.value, text: parsed.text, raw: parsed.raw };
  } catch (error) {
    const message = normalizeText(error instanceof Error ? error.message : String(error), server, ids);
    return { status: 0, headers: {}, body: message, text: true, raw: message, error: message };
  }
};
const fieldValue = (value: Json, field: string): Json | undefined => {
  const parts = field.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let current: Json | undefined = value;
  for (const part of parts) {
    if (current === undefined || current === null) return undefined;
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (typeof current === 'object') {
      current = (current as Record<string, Json>)[part];
    } else return undefined;
  }
  return current;
};
const sameJson = (a: Json | undefined, b: Json | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);
const fieldMatches = (value: Json, until: { field: string; in: Json[] }): boolean => {
  const field = fieldValue(value, until.field);
  return until.in.some((item) => sameJson(field, item));
};
// A kept address also gives its origin, as {{name_origin}}.
const keepOrigin = (vars: Record<string, string>, name: string) => {
  const origin = /^https?:\/\/[^/]+/.exec(vars[name] ?? '')?.[0];
  if (origin) vars[`${name}_origin`] = origin;
};
const keepValue = (value: Json | undefined): string => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);

// --- snapshot and data comparison ---
const snapshot = async (server: Server, sceneId: string, hostSafe = false): Promise<string> => {
  const hostRoot = hostSceneRoot(server, sceneId);
  const gitDir = path.join(hostRoot, 'repo', '.git');
  const canHost = hostSafe && existsSync(gitDir) && lstatSync(gitDir).isDirectory() && !existsSync(path.join(gitDir, 'worktrees'));
  if (canHost) {
    const proc = spawn(['/bin/sh', snapshotScript, hostRoot, pSceneRoot(sceneId)], {
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: emptyHome, TMPDIR: process.env.TMPDIR || '/tmp', LANG: 'C.UTF-8', LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' },
      stdout: 'pipe', stderr: 'pipe', stdin: 'ignore',
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout as ReadableStream).text(),
      new Response(proc.stderr as ReadableStream).text(),
      proc.exited,
    ]);
    if (code === 0) return stdout;
    return `@@ snapshot-error\n${code}\n${stdout}\n${stderr}`;
  }
  const result = await runBwrap(server, { cwd: '/p', args: [snapshotScript, pSceneRoot(sceneId)], timeoutMs: 20_000 });
  if (result.code === 0) return result.stdout;
  return `@@ snapshot-error\n${result.code}\n${result.stdout}\n${result.stderr}`;
};
const parseSnapshot = (text: string): Map<string, string> => {
  const out = new Map<string, string>();
  const parts = text.split(/\n@@ /);
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i] as string;
    const newline = part.indexOf('\n');
    const heading = (newline < 0 ? part : part.slice(0, newline)).trim();
    const content = newline < 0 ? '' : part.slice(newline + 1);
    out.set(heading, content);
  }
  return out;
};
// Reconciled asynchronously when our own project registration changes settings.json; not git output.
const extraQuietData = new Set(['project-identities.json']);
// Stores that only grow. A scene is compared by the records it adds or changes, not by what earlier scenes left.
const storesAtStart = new Map<string, Map<string, string>>();
const rememberStores = (server: Server): void => {
  const seen = new Map<string, string>();
  const data = path.join(server.dir, 'data');
  for (const name of readdirSync(data)) if (name.endsWith('.json')) try {
    const records = (JSON.parse(readFileSync(path.join(data, name), 'utf8')) as { records?: unknown }).records;
    if (records && typeof records === 'object') for (const [key, item] of Object.entries(records)) seen.set(`${name}\0${key}`, JSON.stringify(item));
  } catch { /* not a store */ }
  storesAtStart.set(server.dir, seen);
};
const withoutOldRecords = (server: Server, name: string, value: Json): Json => {
  const seen = storesAtStart.get(server.dir);
  if (!seen || !value || typeof value !== 'object' || Array.isArray(value)) return value;
  const records = value.records;
  if (!records || typeof records !== 'object' || Array.isArray(records)) return value;
  return { ...value, records: Object.fromEntries(Object.entries(records).filter(([key, item]) => seen.get(`${name}\0${key}`) !== JSON.stringify(item))) };
};
const readDataFile = (server: Server, name: string, ids?: SceneIds): Json | undefined => {
  if (extraQuietData.has(name)) return undefined;
  const file = path.join(server.dir, 'data', name);
  if (!existsSync(file)) return undefined;
  try {
    const text = readFileSync(file, 'utf8');
    const parsed = parse(text);
    return normalizeDataValue(name, withoutOldRecords(server, name, parsed.value), server, ids);
  } catch {
    try { return normalizeStringExtra(readFileSync(file).toString('base64'), ids); } catch { return undefined; }
  }
};
const changedData = (server: Server, before: Map<string, string>, after: Map<string, string>, ids?: SceneIds): Record<string, Json> => {
  const changed: Record<string, Json> = {};
  // In name order, so that both servers number their ids alike.
  for (const [name, mark] of [...after].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (before.get(name) === mark || extraQuietData.has(name)) continue;
    const value = readDataFile(server, name, ids);
    changed[normalizeStringExtra(name, ids)] = value === undefined ? '<removed>' : value;
  }
  for (const name of before.keys()) if (!after.has(name)) changed[normalizeStringExtra(name, ids)] = '<removed>';
  return changed;
};
const touchedData = (server: Server, name: string, ids?: SceneIds): Json | undefined => {
  // A changed file key was normalised; for the untouched side look by its exact original name.
  const data = path.join(server.dir, 'data');
  let names: string[];
  try { names = readdirSync(data); } catch { return undefined; }
  const original = names.find((item) => normalizeStringExtra(item) === name) ?? names.find((item) => normalizeStringExtra(item, ids) === name);
  return original === undefined ? undefined : readDataFile(server, original, ids);
};

// --- comparison helpers ---
type RawDiff = { rawName: string; old: Json; now: Json };
const rawBrief = (value: Json | undefined) => brief(value, 360);
const statusKind = (status: number) => status === 0 ? 'no answer' : status < 400 ? 'answered' : status < 500 ? '4xx' : '5xx';
const diffStatus = (statusOld: number, statusNow: number): RawDiff => ({
  rawName: `status: ${statusKind(statusOld)} -> ${statusKind(statusNow)}`,
  old: statusOld, now: statusNow,
});
const diffBody = (oldReply: SideReply, nowReply: SideReply): RawDiff[] => {
  const out: RawDiff[] = [];
  if (oldReply.text !== nowReply.text) out.push({
    rawName: `answer type: ${oldReply.text ? 'plain text' : 'JSON'} -> ${nowReply.text ? 'plain text' : 'JSON'}`,
    old: oldReply.text ? brief(oldReply.body, 160) : 'JSON',
    now: nowReply.text ? brief(nowReply.body, 160) : 'JSON',
  });
  const temp: Diff[] = [];
  differences('answer', oldReply.body, nowReply.body, temp);
  for (const item of temp) out.push({ rawName: item.name, old: item.old, now: item.now });
  return out;
};
const diffHeaders = (oldHeaders: Record<string, string>, nowHeaders: Record<string, string>): RawDiff[] => {
  const out: RawDiff[] = [];
  for (const name of [...new Set([...Object.keys(oldHeaders), ...Object.keys(nowHeaders)])].sort()) {
    const a = oldHeaders[name];
    const b = nowHeaders[name];
    if (a === b) continue;
    const what = a === undefined ? 'nothing -> present' : b === undefined ? 'present -> nothing' : 'differs';
    out.push({ rawName: `header ${name}: ${what}`, old: a ?? '<absent>', now: b ?? '<absent>' });
  }
  return out;
};
const diffSnapshot = (oldText: string, nowText: string): RawDiff[] => {
  const oldSections = parseSnapshot(normalizeStringExtra(oldText));
  const nowSections = parseSnapshot(normalizeStringExtra(nowText));
  if (oldSections.size === 0 && nowSections.size === 0 && oldText !== nowText) {
    return [{ rawName: 'snapshot differs', old: rawBrief(oldText), now: rawBrief(nowText) }];
  }
  const out: RawDiff[] = [];
  const headings = new Set([...oldSections.keys(), ...nowSections.keys()]);
  for (const heading of headings) {
    const a = oldSections.get(heading);
    const b = nowSections.get(heading);
    if (a === b) continue;
    const what = a === undefined ? 'missing -> present' : b === undefined ? 'present -> missing' : 'differs';
    out.push({ rawName: `snapshot ${heading}: ${what}`, old: a === undefined ? '<absent>' : rawBrief(a), now: b === undefined ? '<absent>' : rawBrief(b) });
  }
  return out;
};
const diffData = (oldChanged: Record<string, Json>, nowChanged: Record<string, Json>, oldServer: Server, targetServer: Server, oldIds?: SceneIds, nowIds?: SceneIds): RawDiff[] => {
  const out: RawDiff[] = [];
  for (const name of [...new Set([...Object.keys(oldChanged), ...Object.keys(nowChanged)])].sort()) {
    const a = Object.hasOwn(oldChanged, name) ? oldChanged[name] : touchedData(oldServer, name, oldIds);
    const b = Object.hasOwn(nowChanged, name) ? nowChanged[name] : touchedData(targetServer, name, nowIds);
    const temp: Diff[] = [];
    if (a === undefined || b === undefined) {
      if (a === b) continue;
      out.push({ rawName: `data ${name}: ${a === undefined ? 'absent' : 'present'} -> ${b === undefined ? 'absent' : 'present'}`, old: a === undefined ? '<absent>' : rawBrief(a), now: b === undefined ? '<absent>' : rawBrief(b) });
    } else {
      differences(`data ${name}`, a, b, temp);
      for (const item of temp) out.push({ rawName: item.name, old: item.old, now: item.now });
    }
  }
  return out;
};
const diffEvents = (oldEvents: EventItem[], nowEvents: EventItem[], oldServer: Server, targetServer: Server, oldIds?: SceneIds, nowIds?: SceneIds): RawDiff[] => {
  const a = oldEvents.map((item) => normalizeValue(item.value, oldServer, oldIds));
  const b = nowEvents.map((item) => normalizeValue(item.value, targetServer, nowIds));
  const temp: Diff[] = [];
  differences('events', a, b, temp);
  return temp.map((item) => ({ rawName: item.name, old: item.old, now: item.now }));
};
// Reads of OpenCode that are background polling of the server, not caused by the git request.
const backgroundOpenCodePaths = new Set(['/api/session/active', '/api/event', '/api/info', '/api/session', '/api/experimental/automation', '/api/project', '/api/plugin']);
const sentFromStub = (entries: Array<Record<string, Json>>, server: Server, ids?: SceneIds): string[] => entries.filter((entry) => {
  const method = String(entry.method ?? '').toUpperCase();
  const rawPath = String(entry.path ?? '');
  const pathname = rawPath.split('?')[0] ?? '';
  return !(method === 'GET' && backgroundOpenCodePaths.has(pathname));
}).map((entry) => {
  const method = String(entry.method ?? '');
  const rawPath = String(entry.path ?? '');
  const body = String(entry.body ?? '');
  let normalizedBody = '';
  if (body) {
    try { normalizedBody = JSON.stringify(normalizeJsonExtra(JSON.parse(body) as Json, ids)); }
    catch { normalizedBody = normalizeText(body, server, ids); }
  }
  const normalizedMethod = normalizeText(method, server, ids);
  const normalizedPath = normalizeText(rawPath, server, ids);
  return `${normalizedMethod} ${normalizedPath}${body ? ` ${normalizedBody}` : ''}`;
}).sort();
const diffOpenCode = (oldSent: string[], nowSent: string[]): RawDiff[] => {
  if (oldSent.length === nowSent.length && oldSent.every((item, i) => item === nowSent[i])) return [];
  return [{ rawName: 'opencode requests differ', old: oldSent.join(' | ') || '<none>', now: nowSent.join(' | ') || '<none>' }];
};

// --- project registration ---
const projectIdFor = (dir: string) => `path_${Buffer.from(dir).toString('base64url')}`;
async function registerProjects(stand: Stand): Promise<void> {
  const paths = selectedScenes.filter((scene) => scene.open !== false).map((scene) => `/p/s/${scene.id}/repo`);
  const unique = [...new Set(paths)];
  for (const server of [stand.old, stand.target]) {
    const file = path.join(server.dir, 'data', 'settings.json');
    let settings: Record<string, unknown> = { projects: [] };
    try { settings = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>; } catch { /* fresh */ }
    const existing = (Array.isArray(settings.projects) ? settings.projects as Array<Record<string, unknown>> : []).filter((project) => !String(project.path ?? '').startsWith('/p/s/'));
    const have = new Set(existing.map((project) => String(project.path ?? '')));
    const additions = unique.filter((dir) => !have.has(dir)).map((dir) => ({ id: projectIdFor(dir), path: dir, label: path.basename(path.dirname(dir)), addedAt: 1700000000000 }));
    const hadStale = Array.isArray(settings.projects) && (settings.projects as Array<Record<string, unknown>>).some((project) => String(project.path ?? '').startsWith('/p/s/'));
    if (additions.length > 0 || hadStale) {
      settings.projects = [...existing, ...additions];
      const text = `${JSON.stringify(settings)}\n`;
      const tmp = `${file}.parity.tmp`;
      writeFileSync(tmp, text, { mode: 0o600 });
      await Bun.spawn(['/bin/mv', tmp, file]).exited;
    }
  }
  // Verify both servers see the registered projects (they reload settings from disk; Blood through its watcher).
  const wanted = new Set(unique);
  for (const server of [stand.old, stand.target]) {
    let seen = false;
    for (let attempt = 0; attempt < 200 && !seen; attempt += 1) {
      try {
        const response = await fetch(`${server.url}/api/config/settings`, {
          headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'identity' },
        });
        if (response.ok) {
          const body = await response.json() as Record<string, unknown>;
          const projects = Array.isArray(body.projects) ? body.projects as Array<Record<string, unknown>> : [];
          const found = new Set(projects.map((project) => String(project.path ?? '')));
          if ([...wanted].every((dir) => found.has(dir))) seen = true;
        }
      } catch { /* server still starting? */ }
      if (!seen) await sleep(50);
    }
    if (!seen) throw new Error(`${server.name} did not see ${unique.length} registered projects`);
  }
}

// --- run one scene ---
type PendingRequest = { old: Promise<SideReply>; now: Promise<SideReply>; builtOld: BuiltRequest; builtNow: BuiltRequest };
type StepCollect = {
  oldReply: SideReply; nowReply: SideReply; builtOld: BuiltRequest; builtNow: BuiltRequest;
  eventsOld: EventItem[]; eventsNow: EventItem[];
  snapOld: string; snapNow: string;
  dataOld: Record<string, Json>; dataNow: Record<string, Json>;
  openOld: string[]; openNow: string[];
  statusOnly: boolean;
  started?: boolean;
  afterDataOld: Map<string, string>; afterDataNow: Map<string, string>;
  endEventsOld: number; endEventsNow: number;
};
async function collectStep(stand: Stand, scene: Scene, step: Step, sideOldVars: Record<string, string>, sideNowVars: Record<string, string>, marks: { eventsOld: number; eventsNow: number; dataOld: Map<string, string>; dataNow: Map<string, string> }, keepOld: Record<string, string>, keepNow: Record<string, string>, testState: TestHookState, hostSafe: boolean, pending: Map<string, PendingRequest>, idsOld: SceneIds, idsNow: SceneIds): Promise<StepCollect> {
  const oldTokens = stand.tokens as Tokens;
  const targetTokens = stand.targetTokens as Tokens;
  const traceStep = process.env.PARITY_TRACE ? { t0: performance.now(), t1: 0, t2: 0, t3: 0 } : null;
  const stepOld = expandStep(step, sideOldVars);
  const stepNow = expandStep(step, sideNowVars);
  let oldReply: SideReply; let nowReply: SideReply;
  let builtOld: BuiltRequest = { method: 'GET', target: '/', headers: {}, description: '' };
  let builtNow: BuiltRequest = builtOld;
  let statusOnly = false;
  let requestCount = 0;
  let answeredOld = false;
  if (stepOld.start !== undefined || stepNow.start !== undefined) {
    const name = stepOld.start ?? stepNow.start ?? '';
    builtOld = buildRequest(stand.old, oldTokens, stepOld);
    builtNow = buildRequest(stand.target, targetTokens, stepNow);
    pending.set(name, {
      old: sendRequest(stand.old, builtOld, idsOld),
      now: sendRequest(stand.target, builtNow, idsNow),
      builtOld, builtNow,
    });
    const marker: SideReply = { status: 0, headers: {}, body: '', text: true, raw: '' };
    return {
      oldReply: marker, nowReply: marker, builtOld, builtNow, eventsOld: [], eventsNow: [], snapOld: '', snapNow: '',
      dataOld: {}, dataNow: {}, openOld: [], openNow: [], statusOnly: true, started: true,
      afterDataOld: marks.dataOld, afterDataNow: marks.dataNow,
      endEventsOld: marks.eventsOld, endEventsNow: marks.eventsNow,
    };
  } else if (stepOld.join !== undefined || stepNow.join !== undefined) {
    const name = stepOld.join ?? stepNow.join ?? '';
    const entry = pending.get(name);
    if (!entry) throw new Error(`join: no started request named ${name}`);
    [oldReply, nowReply] = await Promise.all([entry.old, entry.now]);
    builtOld = entry.builtOld;
    builtNow = entry.builtNow;
    requestCount = 1;
    if (oldReply.status < 400) answeredOld = true;
    statusOnly = oldReply.status !== nowReply.status;
  } else if (stepOld.sh !== undefined) {
    const runShell = async (server: Server, shell: string): Promise<void> => {
      if (testState.skipShServers.has(server.name)) return;
      await runBwrap(server, { cwd: `/p/s/${scene.id}/repo`, shell, timeoutMs: 30_000 });
    };
    await Promise.all([runShell(stand.old, stepOld.sh), runShell(stand.target, stepNow.sh ?? stepOld.sh)]);
    const marker: SideReply = { status: 0, headers: {}, body: '', text: true, raw: '' };
    oldReply = marker; nowReply = marker;
    builtOld = { method: 'SH', target: stepOld.sh, headers: {}, description: `sh ${stepOld.sh}` };
    builtNow = { method: 'SH', target: stepNow.sh ?? stepOld.sh, headers: {}, description: `sh ${stepNow.sh ?? stepOld.sh}` };
    statusOnly = false;
  } else {
    builtOld = buildRequest(stand.old, oldTokens, stepOld);
    builtNow = buildRequest(stand.target, targetTokens, stepNow);
    if (stepOld.until) {
      const began = Date.now();
      for (;;) {
        [oldReply, nowReply] = await Promise.all([sendRequest(stand.old, builtOld, idsOld), sendRequest(stand.target, builtNow, idsNow)]);
        requestCount += 1;
        if (oldReply.status < 400) answeredOld = true;
        if (fieldMatches(oldReply.raw, stepOld.until) && fieldMatches(nowReply.raw, stepOld.until)) break;
        if (Date.now() - began > 20_000) break;
        await sleep(100);
      }
    } else {
      [oldReply, nowReply] = await Promise.all([sendRequest(stand.old, builtOld, idsOld), sendRequest(stand.target, builtNow, idsNow)]);
      requestCount = 1;
      if (oldReply.status < 400) answeredOld = true;
    }
    statusOnly = oldReply.status !== nowReply.status;
    if (derived || walkCount > 0) await Promise.all([settled(stand.old, builtOld, oldReply), settled(stand.target, builtNow, nowReply)]);
  }
  // Coverage uses the request sent to the old server.
  if (builtOld.method !== 'SH') {
    const pathname = builtOld.target.split('?')[0] ?? '/';
    const route = matchRoute(builtOld.method, pathname);
    if (route) {
      route.requests += requestCount;
      if (answeredOld) route.answered = true;
    }
  }
  // Update keep maps per server so later steps can follow server-specific ids.
  if (stepOld.keep) for (const [name, field] of Object.entries(stepOld.keep)) {
    if (builtOld.method === 'SH') continue;
    keepOld[name] = keepValue(fieldValue(oldReply.raw, field));
    sideOldVars[name] = keepOld[name] as string;
    keepOrigin(sideOldVars, name);
    keepNow[name] = keepValue(fieldValue(nowReply.raw, field));
    sideNowVars[name] = keepNow[name] as string;
    keepOrigin(sideNowVars, name);
  }
  if (traceStep) traceStep.t1 = performance.now();
  let snapOld = ''; let snapNow = '';
  const openPromise = Promise.all([drainStub(stand.old), drainStub(stand.target)]);
  if (!statusOnly) {
    const [rawSnapOld, rawSnapNow] = await Promise.all([snapshot(stand.old, scene.id, hostSafe), snapshot(stand.target, scene.id, hostSafe)]);
    snapOld = normalizeText(rawSnapOld, stand.old, idsOld);
    snapNow = normalizeText(rawSnapNow, stand.target, idsNow);
    // Snapshots usually cover the local event write; a short wait catches a very fast snapshot.
    await sleep(3);
  }
  const [openEntriesOld, openEntriesNow] = await openPromise;
  const openOld = sentFromStub(openEntriesOld, stand.old, idsOld);
  const openNow = sentFromStub(openEntriesNow, stand.target, idsNow);
  if (traceStep) traceStep.t2 = performance.now();
  if (traceStep) traceStep.t3 = performance.now();
  const afterMarksOld = walk(path.join(stand.old.dir, 'data'));
  const afterMarksNow = walk(path.join(stand.target.dir, 'data'));
  if (traceStep) console.error(`  tinternal req=${Math.round(traceStep.t1 - traceStep.t0)} stub=${Math.round(traceStep.t2 - traceStep.t1)} snap=${Math.round(traceStep.t3 - traceStep.t2)} tail=${Math.round(performance.now() - traceStep.t3)}`);
  const eventsOld = statusOnly ? [] : (eventsOfTarget.get(stand.old.dir)?.events.slice(marks.eventsOld) ?? []);
  const eventsNow = statusOnly ? [] : (eventsOfTarget.get(stand.target.dir)?.events.slice(marks.eventsNow) ?? []);
  const dataOld = changedData(stand.old, marks.dataOld, afterMarksOld, idsOld);
  const dataNow = changedData(stand.target, marks.dataNow, afterMarksNow, idsNow);
  return {
    oldReply, nowReply, builtOld, builtNow, eventsOld, eventsNow, snapOld, snapNow, dataOld, dataNow, openOld, openNow, statusOnly,
    afterDataOld: afterMarksOld, afterDataNow: afterMarksNow,
    endEventsOld: eventsOfTarget.get(stand.old.dir)?.events.length ?? 0,
    endEventsNow: eventsOfTarget.get(stand.target.dir)?.events.length ?? 0,
  };
}
const eventsOfTarget = new Map<string, Events>();
// Events for the old server live in stand.events; target uses this map (populated in setup).
// Test hook only: PARITY_TEST_SKIP_SH=<server> skips a scene's shell step there to prove a difference is seen.
type TestHookState = { skipShServers: Set<string> };
const testState: TestHookState = { skipShServers: new Set<string>() };

function rawDiffsToRecords(scene: Scene, stepIndex: number, request: string, address: string, raw: RawDiff[]): DiffRecord[] {
  return raw.map((item) => ({
    scene: scene.id, step: stepIndex, request, name: `${address} ${item.rawName}`, old: item.old, now: item.now,
  }));
}
const addressFor = (built: BuiltRequest): string => {
  if (built.method === 'SH') return 'sh';
  const pathname = built.target.split('?')[0] ?? '/';
  const route = matchRoute(built.method, pathname);
  return route ? `${route.method} ${route.path}` : `${built.method} ${pathname}`;
};
async function runScene(stand: Stand, scene: Scene, overrideSteps?: Step[], testHook?: TestHookState): Promise<SceneResult> {
  const hooks = testHook ?? testState;
  const old = stand.old; const target = stand.target;
  const traceStart = performance.now();
  rememberStores(old); rememberStores(target);
  try {
    await Promise.all([prepareFixture(stand, old, scene.repo, scene.id), prepareFixture(stand, target, scene.repo, scene.id)]);
  } catch (error) {
    try { rmSync(hostSceneRoot(old, scene.id), { recursive: true, force: true }); } catch { /* gone */ }
    try { rmSync(hostSceneRoot(target, scene.id), { recursive: true, force: true }); } catch { /* gone */ }
    throw error;
  }
  if (process.env.PARITY_TRACE) console.error(`trace ${scene.id} prepare ${Math.round(performance.now() - traceStart)}ms`);
  const dataDirOld = path.join(old.dir, 'data'); const dataDirTarget = path.join(target.dir, 'data');
  const infoOld = stand.fixtureInfo?.get(`${old.dir}\0${scene.repo}`);
  const infoNow = stand.fixtureInfo?.get(`${target.dir}\0${scene.repo}`);
  const hostSafe = infoOld !== undefined && infoNow !== undefined && !infoOld.rebuild && !infoNow.rebuild;
  const marks = { eventsOld: eventsOfTarget.get(old.dir)?.events.length ?? stand.events?.events.length ?? 0, eventsNow: eventsOfTarget.get(target.dir)?.events.length ?? 0, dataOld: walk(dataDirOld), dataNow: walk(dataDirTarget) };
  const varsOld: Record<string, string> = { repo: `/p/s/${scene.id}/repo`, root: `/p/s/${scene.id}`, remote: `/p/s/${scene.id}/remote.git` };
  const varsNow: Record<string, string> = { ...varsOld };
  const keepOld: Record<string, string> = {}; const keepNow: Record<string, string> = {};
  const idsOld = makeSceneIds(old); const idsNow = makeSceneIds(target);
  const pending = new Map<string, PendingRequest>();
  const steps = overrideSteps ?? scene.steps;
  const diffs: DiffRecord[] = [];
  let comparedSteps = 0;
  try {
    for (const [idx, step] of steps.entries()) {
      comparedSteps += 1;
      const stepStart = performance.now();
      const collected = await collectStep(stand, scene, step, varsOld, varsNow, marks, keepOld, keepNow, hooks, hostSafe, pending, idsOld, idsNow);
      if (process.env.PARITY_TRACE) console.error(`trace ${scene.id}#${idx + 1} step ${Math.round(performance.now() - stepStart)}ms hostSafe=${hostSafe}`);
      if (collected.started) continue;
      const request = collected.builtOld.description;
      const address = collected.builtOld.method === 'SH' ? 'sh' : addressFor(collected.builtOld);
      if (process.env.PARITY_STATUS) console.error(`${scene.id}#${idx + 1} ${address} old=${collected.oldReply.status} now=${collected.nowReply.status} ${request.slice(0, 180)}`);
      if (process.env.PARITY_STATUS && collected.nowReply.status >= 400) console.error(`   now ${JSON.stringify(collected.nowReply.body)?.slice(0, 300)}`);
      let raws: RawDiff[] = [];
      if (collected.oldReply.status !== collected.nowReply.status) {
        raws = [diffStatus(collected.oldReply.status, collected.nowReply.status)];
      } else if (collected.builtOld.method !== 'SH') {
        raws = [
          ...diffBody(collected.oldReply, collected.nowReply),
          ...diffHeaders(collected.oldReply.headers, collected.nowReply.headers),
          ...diffOpenCode(collected.openOld, collected.openNow),
          ...diffSnapshot(collected.snapOld, collected.snapNow),
          ...diffData(collected.dataOld, collected.dataNow, old, target, idsOld, idsNow),
          ...diffEvents(collected.eventsOld, collected.eventsNow, old, target, idsOld, idsNow),
        ];
      } else {
        raws = [
          ...diffSnapshot(collected.snapOld, collected.snapNow),
          ...diffData(collected.dataOld, collected.dataNow, old, target, idsOld, idsNow),
          ...diffEvents(collected.eventsOld, collected.eventsNow, old, target, idsOld, idsNow),
        ];
      }
      // A late writer or a delayed event is checked once more before it is called a difference.
      if (raws.length > 0 && collected.oldReply.status === collected.nowReply.status) {
        const onlyTransient = raws.every((item) => /^(snapshot|data|events)/.test(item.rawName));
        if (onlyTransient && collected.builtOld.method !== 'SH') {
          await sleep(80);
          const [rawSnapOld, rawSnapNow] = await Promise.all([snapshot(old, scene.id, hostSafe), snapshot(target, scene.id, hostSafe)]);
          const snapOld = normalizeText(rawSnapOld, old, idsOld);
          const snapNow = normalizeText(rawSnapNow, target, idsNow);
          const afterOld = walk(dataDirOld); const afterNow = walk(dataDirTarget);
          let lateOld = collected.eventsOld; let lateNow = collected.eventsNow;
          if (stand.events) lateOld = stand.events.events.slice(marks.eventsOld);
          const targetEvents = eventsOfTarget.get(target.dir);
          if (targetEvents) lateNow = targetEvents.events.slice(marks.eventsNow);
          const retry = [
            ...diffSnapshot(snapOld, snapNow),
            ...diffData(changedData(old, marks.dataOld, afterOld, idsOld), changedData(target, marks.dataNow, afterNow, idsNow), old, target, idsOld, idsNow),
            ...diffEvents(lateOld, lateNow, old, target, idsOld, idsNow),
          ];
          raws = raws.filter((item) => !/^(snapshot|data|events)/.test(item.rawName)).concat(retry);
        }
      }
      diffs.push(...rawDiffsToRecords(scene, idx + 1, request, address, raws));
      marks.dataOld = collected.afterDataOld;
      marks.dataNow = collected.afterDataNow;
      marks.eventsOld = collected.endEventsOld;
      marks.eventsNow = collected.endEventsNow;
    }
  } finally {
    try { rmSync(hostSceneRoot(old, scene.id), { recursive: true, force: true }); } catch { /* gone */ }
    try { rmSync(hostSceneRoot(target, scene.id), { recursive: true, force: true }); } catch { /* gone */ }
  }
  return { scene, steps: comparedSteps, diffs };
}
async function shrinkWalkScene(stand: Stand, scene: Scene, initial: SceneResult, targetDiff: DiffRecord, hooks: TestHookState): Promise<SceneResult> {
  let current = scene;
  let best = initial;
  if (!best.diffs.some((item) => item.name === targetDiff.name)) return best;
  let attempts = 0;
  let improved = true;
  while (improved && current.steps.length > 1 && attempts < 24) {
    improved = false;
    for (let i = 0; i < current.steps.length && attempts < 24; i += 1) {
      const candidate: Scene = { ...current, steps: [...current.steps.slice(0, i), ...current.steps.slice(i + 1)] };
      const result = await runScene(stand, candidate, undefined, hooks);
      attempts += 1;
      if (result.diffs.some((item) => item.name === targetDiff.name)) {
        current = candidate;
        best = { ...result, scene: current };
        improved = true;
        break;
      }
    }
  }
  return { ...best, scene, minimized: current };
}

// --- setup stands, register projects, tokens and event streams ---
let setupError: unknown;
try {
  await Promise.all(stands.map(async (stand) => {
    await registerProjects(stand);
    stand.tokens = await mintTokens(stand.old);
    stand.targetTokens = await mintTokens(stand.target);
    const eventsOld = new Events(stand.old);
    const eventsTarget = new Events(stand.target);
    stand.events = eventsOld;
    eventsOfTarget.set(stand.old.dir, eventsOld);
    eventsOfTarget.set(stand.target.dir, eventsTarget);
    await Promise.all([eventsOld.ready(), eventsTarget.ready()]);
    await sleep(120);
    // Discard startup chatter and any settings-watch events from registration.
    await Promise.all([drainStub(stand.old), drainStub(stand.target)]);
    eventsOld.events.length = 0;
    eventsTarget.events.length = 0;
  }));
} catch (error) {
  setupError = error;
  console.error(`run: setup failed: ${error instanceof Error ? error.message : String(error)}`);
  for (const stand of stands) stand.events?.stop();
  for (const event of eventsOfTarget.values()) event.stop();
  cleanupScratch();
  process.exit(2);
}
void setupError;

// --- work queue across stands ---
const testHookState: TestHookState = { skipShServers: new Set((process.env.PARITY_TEST_SKIP_SH ?? '').split(',').map((item) => item.trim()).filter(Boolean)) };
const work = [...selectedScenes];
const results: SceneResult[] = [];
let nextIndex = 0;
let comparedAtAll = 0;
const startedAt = performance.now();
await Promise.all(stands.map(async (stand) => {
  for (;;) {
    const index = nextIndex;
    nextIndex += 1;
    if (index >= work.length) return;
    const scene = work[index] as Scene;
    try {
      let result = await runScene(stand, scene, undefined, testHookState);
      comparedAtAll += result.steps;
      const walkScene = scene.id.startsWith('w_');
      if (walkScene && result.diffs.length > 0) {
        const minimized = await shrinkWalkScene(stand, { ...scene, steps: scene.steps }, result, result.diffs[0] as DiffRecord, testHookState);
        if (minimized.minimized) result = { ...minimized, scene, minimized: minimized.minimized };
      }
      results.push({ ...result, scene });
    } catch (error) {
      console.error(`run: scene ${scene.id} on stand ${stand.index} failed: ${error instanceof Error ? error.message : String(error)}`);
      results.push({ scene, steps: 0, diffs: [{ scene: scene.id, step: 0, request: '', name: 'scene failed', old: '', now: error instanceof Error ? error.message : String(error) }] });
    }
  }
}));

// Sort results in selected scene order for deterministic output.
const order = new Map(selectedScenes.map((scene, index) => [scene.id, index]));
results.sort((a, b) => (order.get(a.scene.id) ?? 0) - (order.get(b.scene.id) ?? 0));
const differencesOut: DiffRecord[] = results.flatMap((result) => result.diffs);
const elapsed = (performance.now() - startedAt) / 1000;

// --- cleanup event streams and caches ---
for (const stand of stands) {
  for (const event of eventsOfTarget.values()) event.stop();
  stand.events?.stop();
}
for (const stand of stands) for (const server of [stand.old, stand.target]) {
  try { rmSync(path.join(server.dir, 's', '.fixtures'), { recursive: true, force: true }); } catch { /* gone */ }
}
for (const stand of stands) for (const server of [stand.old, stand.target]) {
  try { rmSync(path.join(server.dir, 's'), { recursive: true, force: true }); } catch { /* gone */ }
}
cleanupScratch();

// --- output ---
const firstStepOf = new Map<string, number>();
for (const diff of differencesOut) {
  const step = firstStepOf.get(diff.scene);
  if (step === undefined || diff.step < step) firstStepOf.set(diff.scene, diff.step);
}
const firstDiffs = differencesOut.filter((diff) => diff.step === firstStepOf.get(diff.scene));
const causes = new Map<string, { name: string; count: number; example: string }>();
for (const diff of firstDiffs) {
  const entry = causes.get(diff.name);
  if (entry) entry.count += 1;
  else causes.set(diff.name, { name: diff.name, count: 1, example: `${diff.scene}#${diff.step} ${diff.request}` });
}
const causeList = [...causes.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
const coverageOut = routes.map((route) => ({ method: route.method, path: route.path, requests: route.requests, answered: route.answered }));
const minimizedOut: Record<string, Step[]> = {};
for (const result of results) if (result.minimized) minimizedOut[result.scene.id] = result.minimized.steps;
const output = {
  pair: pairArg,
  states: statePaths,
  scenes: results.length,
  steps: comparedAtAll,
  differences: differencesOut,
  coverage: coverageOut,
  minimized: minimizedOut,
};
mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);

if (causeList.length > 0) {
  console.log(`causes (${differencesOut.length} differences, ${firstDiffs.length} in first differing steps, ${causeList.length} names):`);
  for (const cause of causeList.slice(0, 40)) {
    const line = `${String(cause.count).padStart(5)}  ${cause.name}  e.g. ${cause.example}`;
    console.log(line.length > 200 ? line.slice(0, 200) : line);
  }
} else {
  console.log('0 differences');
}
console.log(`compared ${results.length} scenes, ${comparedAtAll} steps in ${elapsed.toFixed(1)} s (${(comparedAtAll / Math.max(elapsed, 0.001)).toFixed(1)} steps/s total, ${(comparedAtAll / Math.max(elapsed, 0.001) / Math.max(stands.length, 1)).toFixed(1)} per stand)`);
const answeredCount = coverageOut.filter((item) => item.answered).length;
console.log(`coverage: ${answeredCount}/${routes.length} addresses answered with status < 400`);
for (const item of coverageOut) {
  if (!item.answered) console.log(`${String(item.requests).padStart(5)}  ${item.method} ${item.path}`);
}

if (differencesOut.length > 0) process.exit(1);
if (comparedAtAll === 0) process.exit(2);
process.exit(0);
