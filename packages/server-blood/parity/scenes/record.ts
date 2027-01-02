// Records git scenes played to the old servers a and b, half of them each, for the daily check.
//   bun scenes/record.ts <state.json> cases/git.jsonl [--only regexp]
import { spawn } from 'bun';
import { gzipSync } from 'node:zlib';
import { hostname } from 'node:os';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { calm, parse, walk, quietFiles } from '../compare.ts';
import type { Server } from '../stand.ts';
import { randomNames } from './random-names.ts';
import type { Canon, CanonEntry, Json, Scene, Step } from './types.ts';
import { clockEnv, clockMount } from '../clock.ts';

const HERE = path.dirname(import.meta.dir);
const SCENES = import.meta.dir;
const FIXED_DATE = '2026-01-02T03:04:05Z';
const GIT_WRAPPER = `#!/bin/sh\n[ -n "\${GIT_AUTHOR_DATE:-}" ] || export GIT_AUTHOR_DATE=${FIXED_DATE}\n[ -n "\${GIT_COMMITTER_DATE:-}" ] || export GIT_COMMITTER_DATE=${FIXED_DATE}\nexec /usr/lib/git-core/git "$@"\n`;
const BASE_ENV: Record<string, string> = {
  PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp',
  XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
  OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_SKIP_START: 'true', OPENCHAMBER_DOCKER: '1',
  OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
};
type Tokens = { device: string; hub: string };

const rawArgs = process.argv.slice(2);
const positional: string[] = [];
let only: RegExp | undefined;
let half: 0 | 1 | undefined;
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i] as string;
  if (arg === '--only') {
    const value = rawArgs[i + 1];
    if (!value) { console.error('record: --only needs a regexp'); process.exit(2); }
    try { only = new RegExp(value); } catch { console.error('record: bad --only regexp'); process.exit(2); }
    i += 1;
  } else if (arg === '--half') {
    half = rawArgs[i + 1] === '1' ? 1 : 0;
    i += 1;
  } else if (arg.startsWith('--')) { console.error(`record: unknown option ${arg}`); process.exit(2); }
  else positional.push(arg);
}
if (positional.length !== 2) {
  console.error('Usage: bun scenes/record.ts <state.json> cases/git.jsonl [--only regexp]');
  process.exit(2);
}
const [statePath, outPath] = positional as [string, string];
if (half === undefined) {
  const parts = [0, 1].map((n) => `${outPath}.${n}`);
  const codes = await Promise.all(parts.map((part, n) => spawn([process.execPath, import.meta.path, ...rawArgs.map((arg) => arg === outPath ? part : arg), '--half', String(n)], { stdout: 'inherit', stderr: 'inherit' }).exited));
  if (codes.some((code) => code !== 0)) process.exit(1);
  const [first = [], second = []] = parts.map((part) => readFileSync(part, 'utf8').trimEnd().split('\n'));
  const head = JSON.parse(first[0] ?? '{}');
  const other = JSON.parse(second[0] ?? '{}');
  Object.assign(head.fixtures, other.fixtures);
  head.skipped = [...new Map([...head.skipped, ...other.skipped].map((item) => [item.scene, item])).values()];
  writeFileSync(outPath, `${[JSON.stringify(head), ...first.slice(1), ...second.slice(1)].join('\n')}\n`);
  for (const part of parts) rmSync(part);
  process.exit(0);
}
const state = JSON.parse(readFileSync(statePath, 'utf8')) as { old: string; servers: Server[] };
const server = state.servers.find((item) => item.name === (half === 0 ? 'a' : 'b'));
if (!server) { console.error('record: no old server a or b in state'); process.exit(2); }

const scratch = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), 'parity-record-'));
const wrapperPath = path.join(scratch, 'git');
const emptyHome = path.join(scratch, 'home');
mkdirSync(emptyHome);
writeFileSync(wrapperPath, GIT_WRAPPER, { mode: 0o755 });
const cleanupScratch = () => { try { rmSync(scratch, { recursive: true, force: true }); } catch { /* gone */ } };

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const templateText = (text: string, vars: Record<string, string>): string => text.replace(/\{\{([A-Za-z0-9_.-]+)\}\}/g, (all, name: string) => Object.hasOwn(vars, name) ? vars[name] as string : all);
const templateJson = (value: Json, vars: Record<string, string>): Json => {
  if (typeof value === 'string') return templateText(value, vars);
  if (Array.isArray(value)) return value.map((item) => templateJson(item, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, templateJson(item, vars)]));
  return value;
};
const expandStep = (step: Step, vars: Record<string, string>): Step => {
  const out: Step = { ...step };
  if (step.path !== undefined) out.path = templateText(step.path, vars);
  if (step.query !== undefined) out.query = Object.fromEntries(Object.entries(step.query).map(([key, value]) => [templateText(key, vars), templateText(value, vars)]));
  if (step.body !== undefined) out.body = templateJson(step.body, vars);
  if (step.raw !== undefined) out.raw = templateText(step.raw, vars);
  if (step.type !== undefined) out.type = templateText(step.type, vars);
  if (step.headers !== undefined) out.headers = Object.fromEntries(Object.entries(step.headers).map(([key, value]) => [key, templateText(value, vars)]));
  if (step.sh !== undefined) out.sh = templateText(step.sh, vars);
  return out;
};
// The player asks one request at a time, so a request answered later is recorded as an ordinary one.
const inOrder = (steps: Step[]): Step[] => steps.filter((step) => step.join === undefined).map(({ start, ...step }) => {
  const keep = { ...step.keep, ...steps.find((other) => start !== undefined && other.join === start)?.keep };
  return Object.keys(keep).length > 0 ? { ...step, keep } : step;
});
const fieldValue = (value: Json, field: string): Json | undefined => {
  const parts = field.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let current: Json | undefined = value;
  for (const part of parts) {
    if (current === undefined || current === null) return undefined;
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (typeof current === 'object') current = (current as Record<string, Json>)[part];
    else return undefined;
  }
  return current;
};
const keepValue = (value: Json | undefined): string => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
const sameJson = (a: Json | undefined, b: Json | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

// --- scenes and selected derived requests ---
const baseScenes: Scene[] = [];
const canon: Canon = {};
for (const file of readdirSync(SCENES).filter((name) => /^git-.*\.ts$/.test(name)).sort()) {
  const mod = await import(path.join(SCENES, file)) as { scenes?: Scene[]; canon?: Canon };
  if (Array.isArray(mod.scenes)) baseScenes.push(...mod.scenes);
  if (mod.canon && typeof mod.canon === 'object') for (const [key, entry] of Object.entries(mod.canon)) canon[key] = entry;
}
const slugPart = (text: string, max = 18) => text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, max) || 'x';
const resolveCanonPath = (routePath: string, entry: CanonEntry): string => {
  if (!routePath.includes('{}')) return routePath;
  const before = entry.before ?? [];
  const keepKeys = before.flatMap((step) => Object.keys(step.keep ?? {}));
  const idKey = keepKeys.find((key) => key === 'id') ?? keepKeys.find((key) => /id$/i.test(key)) ?? keepKeys[0];
  if (idKey) return routePath.replaceAll('{}', `{{${idKey}}}`);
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
      { label: 'num-string', value: '5' },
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
// One representative for every (address, kind of broken request), with the same ids as scenes/run.ts.
function selectedDerivedScenes(): Scene[] {
  const out: Scene[] = [];
  const seen = new Set<string>();
  let serial = 0;
  const add = (key: string, entry: CanonEntry, kind: string, variant: string, step: Step, open: false | undefined = undefined) => {
    serial += 1;
    const space = key.indexOf(' ');
    const method = space > 0 ? key.slice(0, space).toUpperCase() : 'GET';
    const routePath = space > 0 ? key.slice(space + 1) : key;
    const id = `d${serial}_${slugPart(method + routePath, 26)}_${slugPart(variant, 26)}`;
    // A canon with setup steps is slow; one representative derived request covers the address there.
    const marker = `${key}\0${(entry.before?.length ?? 0) > 0 ? 'one' : kind}`;
    if (seen.has(marker)) return;
    seen.add(marker);
    const scene: Scene = { id, repo: entry.repo, steps: [...(entry.before ? cloneJson(entry.before) : []), step] };
    if (open === false) scene.open = false;
    out.push(scene);
  };
  for (const [key, entry] of Object.entries(canon)) {
    const base = canonStepFrom(key, entry);
    const query = base.query ?? {};
    const queryFields = Object.keys(query);
    const body = entry.body;
    for (const field of queryFields) {
      for (const variant of deriveFieldVariants(query[field] as Json, field)) {
        const nextQuery = { ...query };
        if (variant.label === 'missing') delete nextQuery[field];
        else nextQuery[field] = typeof variant.value === 'string' ? variant.value : JSON.stringify(variant.value ?? null);
        add(key, entry, `q-${variant.label}`, `q-${field}-${variant.label}`, { ...base, query: nextQuery });
      }
    }
    if (body !== undefined && body && typeof body === 'object' && !Array.isArray(body)) {
      for (const at of bodyPaths(body)) {
        const found = getAt(body, at);
        if (!found) continue;
        for (const variant of deriveFieldVariants(found.value as Json, at[at.length - 1] as string)) {
          const nextBody = mutateAt(body, at, variant.label === 'missing' ? 'delete' : 'set', variant.value);
          add(key, entry, `b-${variant.label}`, `b-${at.join('-')}-${variant.label}`, { ...base, body: nextBody });
        }
      }
      add(key, entry, 'b-extra-field', 'b-extra-field', { ...base, body: { ...cloneJson(body) as Record<string, Json>, parityUnknown: 1 } });
      const bodyText = JSON.stringify(body);
      add(key, entry, 'body-null', 'body-null', { ...base, body: null });
      add(key, entry, 'body-array', 'body-array', { ...base, body: [] });
      add(key, entry, 'body-string', 'body-string', { ...base, body: 'x' });
      add(key, entry, 'body-cut', 'body-cut', { ...base, raw: bodyText.slice(0, -1), type: 'application/json' });
      add(key, entry, 'body-no-type', 'body-no-type', { ...base, raw: bodyText });
      add(key, entry, 'body-empty', 'body-empty', { ...base, raw: '', type: 'application/json' });
      add(key, entry, 'q-extra-field', 'q-extra-field', { ...base, query: { ...query, parityUnknown: '1' } });
    } else if (queryFields.length > 0) {
      add(key, entry, 'q-extra-field', 'q-extra-field', { ...base, query: { ...query, parityUnknown: '1' } });
    }
    for (const who of ['none', 'device', 'hub'] as const) add(key, entry, `who-${who}`, `who-${who}`, { ...base, who });
    add(key, entry, 'open-false', 'open-false', base, false);
    const concretePath = (base.path ?? '/').split('?')[0] ?? '/';
    const methods = new Set<string>(['GET']);
    const wrong = ['PATCH', 'PUT', 'DELETE', 'POST', 'GET', 'HEAD'].find((method) => !methods.has(method) && method !== base.method) ?? 'PATCH';
    add(key, entry, 'wrong-method', `wrong-method-${wrong}`, { ...base, method: wrong });
  }
  return out;
}
const allScenes: Scene[] = [...baseScenes, ...selectedDerivedScenes()];
const considered = allScenes.filter((scene) => {
  if (!only) return true;
  if (only.test(scene.id)) return true;
  return scene.steps.some((step) => only!.test(`${step.method ?? ''} ${step.path ?? ''}`));
});

// --- skip reasons visible before playing ---
const skipped: { scene: string; why: string }[] = [];
const recordable: Scene[] = [];
for (const scene of considered) {
  const text = JSON.stringify(scene);
  if (scene.repo.startsWith('net_') || text.includes('127.0.0.1:18765')) { skipped.push({ scene: scene.id, why: 'HTTP remote server (socket)' }); continue; }
  if (scene.steps.some((step) => step.who === 'device' || step.who === 'hub')) { skipped.push({ scene: scene.id, why: 'device/hub token' }); continue; }
  if (scene.steps.some((step) => /\/api\/(openchamber\/events|event)\b/.test(step.path ?? '') || step.headers?.accept?.includes('event-stream'))) { skipped.push({ scene: scene.id, why: 'event stream' }); continue; }
  recordable.push(scene);
}

// --- sandbox and fixture helpers ---
const fixturesScript = path.join(SCENES, 'fixtures.sh');
const snapshotScript = path.join(SCENES, 'snapshot.sh');
const hostSceneRoot = (sceneId: string) => path.join(server.dir, 's', sceneId);
const pSceneRoot = (sceneId: string) => `/p/s/${sceneId}`;
type BwrapOptions = { cwd?: string; shell?: string; args?: string[]; timeoutMs?: number };
const runBwrap = async (options: BwrapOptions): Promise<{ code: number; stdout: string; stderr: string }> => {
  const env = { ...BASE_ENV, ...clockEnv() };
  const cmd = options.shell !== undefined ? ['/bin/sh', '-c', options.shell] : ['/bin/sh', ...(options.args ?? [])];
  const bwrapArgs = [
    'bwrap', '--die-with-parent', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', wrapperPath, '/usr/bin/git',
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
    return { code: timedOut ? 124 : code, stdout, stderr: timedOut ? `${stderr}\nrecord: timeout` : stderr };
  } finally { clearTimeout(timer); }
};
const scanGitConfigs = (rootHost: string, cacheRoot: string, name: string): { rebuild: boolean; patchFiles: string[] } => {
  let rebuild = false;
  const patchFiles: string[] = [];
  const netPattern = new RegExp(`/s/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`);
  const visitDir = (dirHost: string, rel: string) => {
    let entries;
    try { entries = readdirSync(dirHost, { withFileTypes: true }); } catch { return; }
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
type FixtureInfo = { rebuild: boolean; patchFiles: string[]; cacheRoot: string };
const fixtureInfo = new Map<string, FixtureInfo>();
const infoForFixture = async (name: string): Promise<FixtureInfo> => {
  const cached = fixtureInfo.get(name);
  if (cached) return cached;
  const cacheRoot = `/p/s/.fixtures/${name}`;
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  if (!existsSync(cacheHost)) {
    mkdirSync(path.join(server.dir, 's', '.fixtures'), { recursive: true });
    const built = await runBwrap({ cwd: '/p', args: [fixturesScript, name, cacheRoot], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} failed (${built.code}): ${built.stderr || built.stdout}`);
  }
  const scan = scanGitConfigs(cacheHost, cacheRoot, name);
  const info: FixtureInfo = { rebuild: scan.rebuild, patchFiles: scan.patchFiles, cacheRoot };
  fixtureInfo.set(name, info);
  return info;
};
const prepareFixture = async (name: string, sceneId: string): Promise<FixtureInfo> => {
  const info = await infoForFixture(name);
  const sceneHost = hostSceneRoot(sceneId);
  mkdirSync(path.dirname(sceneHost), { recursive: true });
  if (existsSync(sceneHost)) rmSync(sceneHost, { recursive: true, force: true });
  if (info.rebuild) {
    const built = await runBwrap({ cwd: '/p', args: [fixturesScript, name, pSceneRoot(sceneId)], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} failed (${built.code}): ${built.stderr || built.stdout}`);
    return info;
  }
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  const proc = spawn(['/bin/cp', '-a', cacheHost, sceneHost], { stdout: 'pipe', stderr: 'pipe' });
  const [stderr, code] = await Promise.all([new Response(proc.stderr as ReadableStream).text(), proc.exited]);
  if (code !== 0) throw new Error(`copy fixture ${name}: ${stderr}`);
  for (const rel of info.patchFiles) {
    const file = path.join(sceneHost, rel);
    try {
      const text = readFileSync(file, 'utf8');
      if (text.includes(info.cacheRoot)) writeFileSync(file, text.split(info.cacheRoot).join(pSceneRoot(sceneId)));
    } catch { /* gone */ }
  }
  return info;
};

// --- normalization (same as run.ts) ---
const uuidPattern = /(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const normalizeStringExtra = (text: string): string => (text.startsWith('<!DOCTYPE html>') ? text.split('<br>')[0] as string : text).replace(uuidPattern, '<uuid>').replace(randomNames, '<random-name>')
  .replace(/oc-integrate-[A-Za-z0-9]{6}(?![A-Za-z0-9])/g, 'oc-integrate-<tmp>')
  .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, (time) => Math.abs(Date.parse(time) - Date.now()) < 86_400_000 ? '<now iso>' : time);
const normalizeJsonExtra = (value: Json): Json => {
  if (typeof value === 'string') return normalizeStringExtra(value);
  if (Array.isArray(value)) return value.map(normalizeJsonExtra);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'expiresAt' && typeof item === 'number' ? '<later ms>' : key === 'host' && item === hostname() ? '<host>' : normalizeJsonExtra(item)]));
  return value;
};
const normalizeValue = (value: Json): Json => normalizeJsonExtra(calm(value, server));
const normalizeText = (text: string): string => normalizeStringExtra(calm(text, server) as string);
const normalizeDataValue = (name: string, value: Json): Json => {
  const normalized = normalizeValue(value);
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
const extraQuietData = new Set(['project-identities.json']);
// The state files hold what every earlier scene left there. A scene is judged by its own part: for each list or
// map in a file, what it added or changed and how much it took away. server/parity_git_tests.blood does the same.
const ownPart = (before: Json | undefined, after: Json): Json => {
  if (!after || typeof after !== 'object' || Array.isArray(after)) return after;
  const old = before && typeof before === 'object' && !Array.isArray(before) ? before as Record<string, Json> : {};
  const out: Record<string, Json> = {};
  for (const [field, value] of Object.entries(after)) {
    if (field === 'revision' || field === 'updatedAt') continue;
    if (!value || typeof value !== 'object') { out[field] = value; continue; }
    const was = old[field] && typeof old[field] === 'object' ? old[field] as Json[] | Record<string, Json> : [];
    const list = Array.isArray(value);
    const known = new Set(Object.values(was).map((item) => JSON.stringify(item)));
    const added = list ? value.filter((item) => !known.has(JSON.stringify(item)))
      : Object.entries(value).filter(([key, item]) => JSON.stringify((was as Record<string, Json>)[key]) !== JSON.stringify(item)).map(([, item]) => item);
    const gone = Object.keys(was).filter((key) => list ? !value.some((item) => JSON.stringify(item) === JSON.stringify((was as Json[])[Number(key)])) : !Object.hasOwn(value, key)).length;
    if (added.length > 0 || gone > 0) out[field] = { added, gone };
  }
  return out;
};
const rawData = (name: string): Json | undefined => {
  try { return parse(readFileSync(path.join(server.dir, 'data', name), 'utf8')).value; } catch { return undefined; }
};
// A worktree is finished in the background after its answer.
const settled = async (): Promise<void> => {
  const file = path.join(server.dir, 'data', 'git-worktree-bootstrap.json');
  for (let i = 0; i < 100; i += 1) {
    if (!existsSync(file) || !/"status":\s*"pending"/.test(readFileSync(file, 'utf8'))) return;
    await Bun.sleep(50);
  }
};

// --- snapshot and delta ---
const calmTemp = (text: string): string => text.replace(/oc-integrate-[A-Za-z0-9]{6}(?![A-Za-z0-9])/g, 'oc-integrate-<tmp>');
const snapshot = async (sceneId: string, hostSafe: boolean): Promise<string> => {
  const hostRoot = hostSceneRoot(sceneId);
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
    if (code === 0) return calmTemp(stdout);
    return `@@ snapshot-error\n${code}\n${stdout}\n${stderr}`;
  }
  const result = await runBwrap({ cwd: '/p', args: [snapshotScript, pSceneRoot(sceneId)], timeoutMs: 20_000 });
  if (result.code === 0) return calmTemp(result.stdout);
  return `@@ snapshot-error\n${result.code}\n${result.stdout}\n${result.stderr}`;
};
const hashText = (text: string): string => new Bun.CryptoHasher('sha256').update(text).digest('hex');
const lineDelta = (before: string, after: string): string => {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA -= 1; endB -= 1; }
  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  if (midA.length * midB.length > 4_000_000) {
    return [...midA.map((line) => `-${line}`), ...midB.map((line) => `+${line}`)].join('\n');
  }
  const n = midA.length; const m = midB.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) {
    dp[i]![j] = midA[i] === midB[j] ? (dp[i + 1]![j + 1] as number) + 1 : Math.max(dp[i + 1]![j] as number, dp[i]![j + 1] as number);
  }
  const out: string[] = [];
  let i = 0; let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) { i += 1; j += 1; }
    else if ((dp[i + 1]![j] as number) >= (dp[i]![j + 1] as number)) { out.push(`-${midA[i]}`); i += 1; }
    else { out.push(`+${midB[j]}`); j += 1; }
  }
  while (i < n) { out.push(`-${midA[i]}`); i += 1; }
  while (j < m) { out.push(`+${midB[j]}`); j += 1; }
  return out.join('\n');
};

// --- project registration ---
const settingsPath = path.join(server.dir, 'data', 'settings.json');
async function registerProjects(scenes: Scene[]): Promise<string> {
  const paths = scenes.filter((scene) => scene.open !== false).map((scene) => `/p/s/${scene.id}/repo`);
  const unique = [...new Set(paths)];
  let settings: Record<string, unknown> = { projects: [] };
  try { settings = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<string, unknown>; } catch { /* fresh */ }
  const existing = (Array.isArray(settings.projects) ? settings.projects as Array<Record<string, unknown>> : []).filter((project) => !String(project.path ?? '').startsWith('/p/s/'));
  const have = new Set(existing.map((project) => String(project.path ?? '')));
  const additions = unique.filter((dir) => !have.has(dir)).map((dir) => ({ id: `path_${Buffer.from(dir).toString('base64url')}`, path: dir, label: path.basename(path.dirname(dir)), addedAt: 1700000000000 }));
  settings.projects = [...existing, ...additions];
  const text = `${JSON.stringify(settings)}\n`;
  const tmp = `${settingsPath}.parity.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  await Bun.spawn(['/bin/mv', tmp, settingsPath]).exited;
  const wanted = new Set(unique);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      const response = await fetch(`${server.url}/api/config/settings`, { headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'identity' } });
      if (response.ok) {
        const body = await response.json() as Record<string, unknown>;
        const projects = Array.isArray(body.projects) ? body.projects as Array<Record<string, unknown>> : [];
        const found = new Set(projects.map((project) => String(project.path ?? '')));
        if ([...wanted].every((dir) => found.has(dir))) return text;
      }
    } catch { /* starting */ }
    await Bun.sleep(50);
  }
  throw new Error('server a did not see registered projects');
}

// --- requests ---
type SideReply = { status: number; type: string; body: Json; text: boolean; raw: Json; headers: Record<string, string> };
const buildRequest = (step: Step) => {
  const method = (step.method ?? 'GET').toUpperCase();
  let pathname = step.path ?? '/';
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  if (step.query && Object.keys(step.query).length > 0) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(step.query)) params.append(key, value);
    pathname += `${pathname.includes('?') ? '&' : '?'}${params.toString()}`;
  }
  const headers: Record<string, string> = { 'accept-encoding': 'identity', origin: server.url, 'sec-fetch-site': 'same-origin' };
  const custom = { ...(step.headers ?? {}) };
  let customCookie = '';
  for (const [key, value] of Object.entries(custom)) {
    const lower = key.toLowerCase();
    if (lower === 'cookie') { customCookie = customCookie ? `${customCookie}; ${value}` : value; continue; }
    headers[lower] = value;
  }
  const who = step.who ?? 'owner';
  if (who === 'owner') headers.cookie = customCookie ? `${server.cookie}; ${customCookie}` : server.cookie;
  else if (customCookie) headers.cookie = customCookie;
  const hasType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
  let body: string | undefined;
  if (step.raw !== undefined) body = step.raw;
  else if (step.body !== undefined) body = JSON.stringify(step.body);
  if (step.type !== undefined) headers['content-type'] = step.type;
  else if (step.body !== undefined && !hasType) headers['content-type'] = 'application/json';
  return { method, target: pathname, headers, body };
};
const sendRequest = async (step: Step): Promise<SideReply> => {
  const built = buildRequest(step);
  const response = await fetch(server.url + built.target, { method: built.method, headers: built.headers, body: built.body, redirect: 'manual', signal: AbortSignal.timeout(25_000) });
  const text = await response.text();
  const parsed = parse(text);
  const raw = parsed.value;
  const headers: Record<string, string> = {};
  for (const [name, value] of response.headers) headers[name.toLowerCase()] = value;
  return { status: response.status, type: response.headers.get('content-type') ?? '', body: normalizeValue(raw), text: parsed.text, raw, headers };
};
const fieldMatches = (value: Json, until: { field: string; in: Json[] }): boolean => {
  const field = fieldValue(value, until.field);
  return until.in.some((item) => sameJson(field, item));
};

// --- record ---
const normalizeStep = (step: Step): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(step)) if (value !== undefined) out[key] = cloneJson(value);
  return out;
};
// Large fixed payloads are stored gzipped so cases/git.jsonl stays small; snapshots stay readable lines.
const compactJson = (value: Json, limit: number): Json => {
  const text = JSON.stringify(value);
  if (text.length <= limit) return value;
  return { $gz: gzipSync(Buffer.from(text)).toString('base64') };
};

const headerSettings = await registerProjects(recordable);
await Bun.sleep(200);
const outputScenes: Record<string, unknown>[] = [];
const skippedExtra: { scene: string; why: string }[] = [];
let totalRequests = 0;
for (const [index, scene] of recordable.entries()) {
  if (index % 2 !== half) continue;
  if (scene.live) { skippedExtra.push({ scene: scene.id, why: 'answered by OpenCode' }); continue; }
  // A stand nobody asks for a while stops itself.
  await fetch(server.stub);
  let info: FixtureInfo;
  try { info = await prepareFixture(scene.repo, scene.id); }
  catch (error) { skippedExtra.push({ scene: scene.id, why: `fixture failed: ${error instanceof Error ? error.message : String(error)}` }); continue; }
  const hostSafe = !info.rebuild;
  // What an earlier scene left here would change the answers of this one.
  for (const left of ['data/git-identities.json', 'home/.local/share/opencode/worktree']) rmSync(path.join(server.dir, left), { recursive: true, force: true });
  const vars: Record<string, string> = { repo: pSceneRoot(scene.id) + '/repo', root: pSceneRoot(scene.id), remote: pSceneRoot(scene.id) + '/remote.git' };
  const keep: Record<string, string> = {};
  let prevSnap = await snapshot(scene.id, hostSafe);
  let prevHash = hashText(prevSnap);
  const marks = walk(path.join(server.dir, 'data'));
  const before = new Map([...marks.keys()].filter((name) => !extraQuietData.has(name)).map((name) => [name, rawData(name)]));
  const stepsOut: Record<string, unknown>[] = [];
  try {
    for (const rawStep of inOrder(scene.steps)) {
      const step = expandStep(rawStep, vars);
      let reply: SideReply | undefined;
      let stepJson: Record<string, unknown> = {};
      if (step.sh !== undefined) {
        stepJson = { sh: rawStep.sh };
        await runBwrap({ cwd: pSceneRoot(scene.id) + '/repo', shell: step.sh, timeoutMs: 30_000 });
      } else {
        const built = buildRequest(step);
        const pathname = built.target.split('?')[0] ?? '/';
        stepJson = normalizeStep(rawStep);
        if (step.until) {
          const began = Date.now();
          for (;;) {
            reply = await sendRequest(step);
            totalRequests += 1;
            if (fieldMatches(reply.raw, step.until) || Date.now() - began > 20_000) break;
            await Bun.sleep(100);
          }
        } else {
          reply = await sendRequest(step);
          totalRequests += 1;
        }
        stepJson.status = reply.status;
        stepJson.replyType = reply.type;
        if (/\/archives(\?|$)/.test(pathname) && !reply.text) reply.body = JSON.parse(JSON.stringify(reply.body, (key, item) => key === 'commit' && /^[0-9a-f]{40}$/.test(item) ? '<commit>' : item)) as Json;
        if (reply.text) stepJson.text = reply.body;
        else stepJson.json = compactJson(reply.body, 8192);
        if (rawStep.keep) {
          for (const [name, field] of Object.entries(rawStep.keep)) {
            keep[name] = keepValue(fieldValue(reply.raw, field));
            vars[name] = keep[name] as string;
          }
        }
      }
      await settled();
      const afterSnap = await snapshot(scene.id, hostSafe);
      const afterHash = hashText(afterSnap);
      if (afterHash !== prevHash) {
        stepJson.snap = { h: afterHash, d: lineDelta(prevSnap, afterSnap) };
        prevSnap = afterSnap;
        prevHash = afterHash;
      }
      stepsOut.push(stepJson);
    }
  } finally {
    try { rmSync(hostSceneRoot(scene.id), { recursive: true, force: true }); } catch { /* gone */ }
  }
  // Only a live OpenCode gives these answers, and the player has none. The live scenes compare them.
  const live = stepsOut.find((step) => /"The stand-in takes no writes"|"sessionsHeld"/.test(JSON.stringify(step.json ?? '')));
  if (live) { skippedExtra.push({ scene: scene.id, why: 'answered by OpenCode' }); continue; }
  const sceneJson: Record<string, unknown> = { id: scene.id, repo: scene.repo, steps: stepsOut };
  const data: Record<string, Json> = {};
  const now = walk(path.join(server.dir, 'data'));
  for (const [name, mark] of now) {
    if (marks.get(name) === mark || extraQuietData.has(name)) continue;
    const value = rawData(name);
    if (value !== undefined) data[name] = compactJson(normalizeDataValue(name, ownPart(before.get(name), value)), 1500);
  }
  for (const name of marks.keys()) if (!now.has(name) && !extraQuietData.has(name)) data[name] = '<removed>';
  if (Object.keys(data).length > 0) sceneJson.data = data;
  // The same worktree gets another name each time, so the files of such a scene cannot be compared.
  if (JSON.stringify(sceneJson).includes('<random-name>')) for (const step of stepsOut) delete step.snap;
  if (scene.open === false) sceneJson.open = false;
  outputScenes.push(sceneJson);
}
const fixturesOut: Record<string, boolean> = {};
for (const [name, info] of fixtureInfo.entries()) fixturesOut[name] = info.rebuild;
const header = {
  group: 'git',
  old: 'packages/web at ee5b826bb2',
  root: '/p',
  settingsGz: gzipSync(Buffer.from(headerSettings)).toString('base64'),
  fixtures: fixturesOut,
  skipped: [...skipped, ...skippedExtra],
};
mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
const lines = [JSON.stringify(header), ...outputScenes.map((scene) => JSON.stringify(scene))];
writeFileSync(outPath, `${lines.join('\n')}\n`);
console.log(`recorded ${outputScenes.length} scenes, ${totalRequests} requests, ${skipped.length + skippedExtra.length} skipped, ${Math.round(readFileSync(outPath).length / 1024)} KiB`);
for (const item of [...skipped, ...skippedExtra]) console.log(`  skipped ${item.scene}: ${item.why}`);
try { rmSync(path.join(server.dir, 's'), { recursive: true, force: true }); } catch { /* gone */ }
cleanupScratch();
