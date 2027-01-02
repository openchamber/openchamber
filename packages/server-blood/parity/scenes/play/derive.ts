import type { Canon, CanonEntry, Json, Scene, Step } from '../types.ts';
import { cloneJson, isObject } from './json.ts';
import type { Route } from './routes.ts';

const resolveCanonPath = (routePath: string, entry: CanonEntry): string => {
  if (!routePath.includes('{}')) return routePath;
  const before = entry.before ?? [];
  const keepKeys = before.flatMap((step) => Object.keys(step.keep ?? {}));
  const idKey = keepKeys.find((key) => key === 'id') ?? keepKeys.find((key) => /id$/i.test(key)) ?? keepKeys[0];
  if (idKey) return routePath.replaceAll('{}', `{{${idKey}}}`);
  let value: string | undefined;
  for (const step of [...before].reverse()) {
    if (isObject(step.body)) {
      const id = step.body.id;
      if (typeof id === 'string' && id) { value = id; break; }
    }
  }
  if (!value && isObject(entry.body)) {
    const id = entry.body.id;
    if (typeof id === 'string' && id) value = id;
  }
  return value ? routePath.replaceAll('{}', value) : routePath;
};

export const canonStepFrom = (key: string, entry: CanonEntry): Step => {
  const space = key.indexOf(' ');
  const method = space > 0 ? key.slice(0, space).toUpperCase() : 'GET';
  const routePath = resolveCanonPath(space > 0 ? key.slice(space + 1) : key, entry);
  const query = { directory: '{{repo}}', ...(entry.query ?? {}) };
  const step: Step = { method, path: routePath, query };
  if (entry.body !== undefined) step.body = cloneJson(entry.body);
  return step;
};

export const slugPart = (text: string, max = 18) => text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, max) || 'x';

type FieldVariant = { label: string; value: Json | undefined };

export const deriveFieldVariants = (value: Json | undefined, keyName: string): FieldVariant[] => {
  const lower = keyName.toLowerCase();
  const isPath = /(dir|path|root|folder|repo|worktree|file|dest|source|snapshot)/.test(lower)
    || (typeof value === 'string' && (value.includes('{{repo}}') || value.includes('{{root}}') || value.startsWith('/p/') || value.startsWith('{{')));
  const out: FieldVariant[] = [
    { label: 'missing', value: undefined },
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
      const arrayPathVariants = [
        ['array-path-outside', '/etc'],
        ['array-path-missing', '{{root}}/missing'],
        ['array-path-not-repo', '/p/project'],
      ] satisfies [string, string][];
      for (const [label, variant] of arrayPathVariants) out.push({ label, value: [variant] });
    }
  }
  return out;
};

export const bodyPaths = (body: Json | undefined, prefix: string[] = []): string[][] => {
  if (!isObject(body)) return [];
  const out: string[][] = [];
  for (const [key, value] of Object.entries(body)) {
    out.push([...prefix, key]);
    if (isObject(value)) out.push(...bodyPaths(value, [...prefix, key]));
  }
  return out;
};

export const getAt = (root: Json, at: string[]): { parent: Record<string, Json>; key: string; value: Json | undefined } | undefined => {
  let current: Json = root;
  for (let i = 0; i < at.length - 1; i += 1) {
    if (!isObject(current)) return undefined;
    const key = at[i];
    if (key === undefined) return undefined;
    const next = current[key];
    if (next === undefined) return undefined;
    current = next;
  }
  if (!isObject(current)) return undefined;
  const key = at[at.length - 1];
  if (key === undefined) return undefined;
  return { parent: current, key, value: Object.hasOwn(current, key) ? current[key] : undefined };
};

export const mutateAt = (root: Json, at: string[], mode: 'delete' | 'set', value?: Json): Json => {
  const copy = cloneJson(root);
  const found = getAt(copy, at);
  if (!found) return copy;
  if (mode === 'delete') delete found.parent[found.key];
  else found.parent[found.key] = value ?? null;
  return copy;
};

export const makeDerivedScenes = (canon: Canon, routes: Route[]): Scene[] => {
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
    for (const field of queryFields) {
      const queryValue = query[field];
      if (queryValue === undefined) continue;
      for (const variant of deriveFieldVariants(queryValue, field)) {
        const nextQuery = { ...query };
        if (variant.label === 'missing') delete nextQuery[field];
        else nextQuery[field] = typeof variant.value === 'string' ? variant.value : JSON.stringify(variant.value ?? null);
        add(entry, key, `q-${field}-${variant.label}`, { ...base, query: nextQuery });
      }
    }
    if (isObject(body)) {
      for (const at of bodyPaths(body)) {
        const found = getAt(body, at);
        if (!found) continue;
        const lastKey = at[at.length - 1];
        if (lastKey === undefined) continue;
        for (const variant of deriveFieldVariants(found.value, lastKey)) {
          const nextBody = mutateAt(body, at, variant.label === 'missing' ? 'delete' : 'set', variant.value);
          add(entry, key, `b-${at.join('-')}-${variant.label}`, { ...base, body: nextBody });
        }
      }
      add(entry, key, 'b-extra-field', { ...base, body: { ...cloneJson(body), parityUnknown: 1 } });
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
    for (const who of ['none', 'device', 'hub'] as const) add(entry, key, `who-${who}`, { ...base, who });
    add(entry, key, 'open-false', base, false);
    const concretePath = (base.path ?? '/').split('?')[0] ?? '/';
    const methods = new Set(routes.filter((route) => route.regex.test(concretePath)).map((route) => route.method));
    const wrong = ['PATCH', 'PUT', 'DELETE', 'POST', 'GET', 'HEAD'].find((method) => !methods.has(method) && method !== base.method) ?? 'PATCH';
    add(entry, key, `wrong-method-${wrong}`, { ...base, method: wrong });
  }
  return out;
};

export const makeRng = (text: string): () => number => {
  let seedValue = 2166136261;
  for (const char of text) { seedValue ^= char.charCodeAt(0); seedValue = Math.imul(seedValue, 16777619); }
  let state = seedValue >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const makeWalkScenes = (count: number, seedText: string, canon: Canon, baseScenes: Map<string, Scene>): Scene[] => {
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
    const chosen = fixtures[Math.floor(random() * fixtures.length) % fixtures.length];
    if (chosen === undefined) continue;
    const repo = chosen;
    const pool = pools.get(repo);
    if (!pool) continue;
    const length = 3 + Math.floor(random() * 6);
    const steps: Step[] = [];
    for (let j = 0; j < length; j += 1) {
      const step = pool[Math.floor(random() * pool.length) % pool.length];
      if (step !== undefined) steps.push(cloneJson(step));
    }
    out.push({ id: `w_${slugPart(seedText, 10)}_${i}_${slugPart(repo, 14)}`, repo, steps });
  }
  return out;
};

export const buildAllScenes = (baseScenes: Map<string, Scene>, canon: Canon, routes: Route[], derived: boolean, walkCount: number, seed: string): Scene[] => {
  const allScenes: Scene[] = [...baseScenes.values()];
  if (derived) allScenes.push(...makeDerivedScenes(canon, routes));
  if (walkCount > 0) allScenes.push(...makeWalkScenes(walkCount, seed, canon, baseScenes));
  return allScenes;
};
