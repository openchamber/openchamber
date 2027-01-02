import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, appendFileSync, writeFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type { Json } from '../model.ts';
import { bases } from './manifest-bases.ts';
import { applyMut, clone, diffWants, getAt, mutationKey, normPath, plainObject, walk } from './manifest-json.ts';
import type { DiffOp, Mut, Segment } from './manifest-json.ts';
import { arrayLimitsAt, numberLimitsAt, stringLimitsAt } from './manifest-limits.ts';
import { buildIcons } from './manifest-icons.ts';
import { buildWidgets } from './manifest-widgets.ts';

const OLD = process.argv[2] ?? '';
if (!OLD) throw new Error('Usage: manifest-cases.ts <built old checkout>');
const SDK = `${OLD}/packages/sdk/src`;
const OUT_DIR = path.join(import.meta.dir, '../../domains/ocmanifest');

const { parseManifestJson } = await import(`${SDK}/parse.ts`);
const { guestIconPackSchema, guestIconPacksSchema } = await import(`${SDK}/icon-schemas.ts`);
const { guestInlineWidgetSchema } = await import(`${SDK}/inline-widget-schemas.ts`);

type ParseSuccess = { ok: true; version?: Json; manifest: Json };
type ParseHostTooOld = { ok: false; code: 'host-too-old'; required: string };
type ParseFailure = { ok: false; code: string; message: string };
type ParseOutcome = ParseSuccess | ParseHostTooOld | ParseFailure;

type Want =
  | { ok: true; version: Json; manifest: Json }
  | { ok: true; version: Json; manifestPatch: DiffOp[] }
  | { required: string }
  | { ok: false; code: string; message: string };

function readParseResult(value: Json): ParseOutcome {
  if (!plainObject(value)) throw new Error('parse result is not an object');
  if (value.ok === true) {
    const manifest = value.manifest;
    if (manifest === undefined) throw new Error('parse success has no manifest');
    const version = value.version;
    if (version === undefined) return { ok: true, manifest };
    return { ok: true, version, manifest };
  }
  if (value.ok !== false) throw new Error('parse result has no ok flag');
  if (typeof value.code !== 'string') throw new Error('parse failure has no code');
  if (value.code === 'host-too-old') {
    if (typeof value.required !== 'string') throw new Error('host-too-old result has no required version');
    return { ok: false, code: 'host-too-old', required: value.required };
  }
  if (typeof value.message !== 'string') throw new Error('parse failure has no message');
  return { ok: false, code: value.code, message: value.message };
}

function parseOutcome(text: string, host: string): ParseOutcome {
  if (host === '') return readParseResult(parseManifestJson(text));
  return readParseResult(parseManifestJson(text, { hostVersion: host }));
}

function wantFromOutcome(r: ParseOutcome): Want {
  if (r.ok) return { ok: true, version: r.version ?? '', manifest: r.manifest };
  if ('required' in r) return { required: r.required };
  return { ok: false, code: r.code, message: r.message };
}

function readCapturedText(line: string): string {
  const row: Json = JSON.parse(line);
  if (plainObject(row) && typeof row.text === 'string') return row.text;
  throw new Error('captured input has no text');
}

const cases: string[] = [];
const seen = new Set<string>();
const mutationsSeen = new Set<string>();

function addDirect(text: string, host: string) {
  const key = `${host}\u0000${text}`;
  if (seen.has(key)) return;
  seen.add(key);
  const want = wantFromOutcome(parseOutcome(text, host));
  cases.push(JSON.stringify({ text, host, want }));
}

function addNamed(name: string, text: string, host: string) {
  const key = `${host}\u0000${text}`;
  const want = wantFromOutcome(parseOutcome(text, host));
  if (seen.has(key)) return;
  seen.add(key);
  cases.push(JSON.stringify({ name, text, host, want }));
}

const baseWants = new Map<string, { version: Json; manifest: Json } | null>();

function addMutation(baseName: string, base: Json, mut: Mut, host = '') {
  const mkey = `${baseName}\u0000${host}\u0000${mutationKey(mut)}`;
  if (mutationsSeen.has(mkey)) return;
  mutationsSeen.add(mkey);
  const mutated = applyMut(base, mut);
  const text = JSON.stringify(mutated);
  if (!baseWants.has(baseName)) {
    const b = readParseResult(parseManifestJson(JSON.stringify(base)));
    baseWants.set(baseName, b.ok ? { version: b.version ?? '', manifest: b.manifest } : null);
  }
  const bw = baseWants.get(baseName);
  let want: Want;
  if (host === '') {
    const r = parseOutcome(text, '');
    if (r.ok && bw) {
      const ops: DiffOp[] = [];
      diffWants(bw.manifest, r.manifest, [], ops);
      want = { ok: true, version: r.version ?? '', manifestPatch: ops };
    } else want = wantFromOutcome(r);
  } else {
    const r = parseOutcome(text, host);
    if (r.ok && bw) {
      const ops: DiffOp[] = [];
      diffWants(bw.manifest, r.manifest, [], ops);
      want = { ok: true, version: r.version ?? '', manifestPatch: ops };
    } else want = wantFromOutcome(r);
  }
  cases.push(JSON.stringify({ base: baseName, mut, host, want }));
}

for (const file of readdirSync(path.join(OLD, 'packages/sdk/examples'))) {
  const p = path.join(OLD, 'packages/sdk/examples', file, 'package.json');
  if (existsSync(p)) {
    const text = readFileSync(p, 'utf8');
    addDirect(text, '');
    addDirect(text, '2.12.1');
  }
}
const extRoot = path.join(OLD, 'packages/extensions');
if (existsSync(extRoot)) {
  for (const entry of readdirSync(extRoot)) {
    const p = path.join(extRoot, entry, 'package.json');
    if (existsSync(p)) {
      const text = readFileSync(p, 'utf8');
      addDirect(text, '');
      addDirect(text, '2.12.1');
    }
  }
}

const tmp = mkdtempSync(path.join(os.tmpdir(), 'ocmanifest-extract-'));
try {
  const src = path.join(tmp, 'src');
  cpSync(SDK, src, { recursive: true });
  const linker = path.join(SDK, '../node_modules');
  if (!existsSync(path.join(src, 'node_modules'))) symlinkSync(linker, path.join(src, 'node_modules'));
  const log = path.join(tmp, 'inputs.jsonl');
  let parse = readFileSync(path.join(src, 'parse.ts'), 'utf8');
  parse = parse.replace("import { z } from 'zod';", "import { z } from 'zod';\nimport { appendFileSync } from 'node:fs';\nconst __log = (kind: string, a: unknown) => { try { appendFileSync(" + JSON.stringify(log) + ", JSON.stringify({kind,text: typeof a === 'string' ? a : JSON.stringify(a)})+'\\n'); } catch {} };");
  parse = parse.replace('export const parseManifest = (document: ManifestDocument): ParseManifestResult => {', 'export const parseManifest = (document: ManifestDocument): ParseManifestResult => {\n  __log(\'parseManifest\', document);');
  parse = parse.replace('export function parseManifestJson(json: string, options?: ManifestHostCheck): ParseManifestResult | HostTooOld {\n  try {', 'export function parseManifestJson(json: string, options?: ManifestHostCheck): ParseManifestResult | HostTooOld {\n  __log(\'parseManifestJson\', json);\n  try {');
  writeFileSync(path.join(src, 'parse.ts'), parse);
  const run = spawnSync(process.execPath, ['test', 'parse.test.ts', 'opencode-plugin.test.ts'], { cwd: src, encoding: 'utf8' });
  if (run.status !== 0) {
    console.error(run.stdout, run.stderr);
    throw new Error('old sdk tests failed');
  }
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    if (!line) continue;
    addDirect(readCapturedText(line), '');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

for (const text of [
  '', ' ', '{', 'null', 'true', '1', '"x"', '[]', '{}',
  '{"openchamber":null}', '{"openchamber":[]}', '{"openchamber":"x"}', '{"openchamber":1}',
  '{"apiVersion":1,"contributes":{}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}},"apiVersion":1}',
  '{"apiVersion":1,"apiVersion":2}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}},"x":1,"b":2}',
  '{"apiVersion":1,"contributes":{"panel":{"icon":"window","name":"A","id":"a","name":"B"}}}',
  '{"apiVersion":1,"panel":{"10":1,"2":2,"a":3,"02":4,"1":5}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a\\u002db","name":"\\u00a0A\\u00a0","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"\\ud83d\\ude00","name":"A","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"😀","name":"A","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"\\u00a0\\u2028A\\u2029\\ufeff","icon":"window"}}}',
  '{"engines":{"openchamber":"9.9.9"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}',
  '{"openchamber":{"engines":{"openchamber":"9.9.9"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":">=2.12.1"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":">=2.12.2"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":"v2.12.1"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":"  >=2.12.1  "},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"version":" 1.0.0 ","openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"version":"1.0.0\\n","openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"version":1,"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"apiVersion":1.0,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":40.0}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":40.5}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":1e2}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":9007199254740992}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"origins":["https://user:pass@example.com","https://example.com/","https://example.com:443/","https://example.com:444/","http://example.com","https://*.example.com","https://localhost","https://127.0.0.1","https://EXAMPLE.com","https://example.com?x","https://example.com#x"]}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"links":{"action":"open","urls":{"origin":"https://*.example.com","identifier":"number","item":["/x/{id}"]}},"page":true}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"links":{"action":"attach","urls":{"origin":"https://*.example.com","identifier":"number","item":["/x/{id}"]}}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"origins":["https://example.com"],"origins":["https://other.com"]}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}},"contributes":{"panel":{"id":"b","name":"B","icon":"window"}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"settings":[{"title":"T","fields":[{"id":"x","label":"X","type":"text","default":1}]}]}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"tools":[{"match":"x","output":"code","language":1}]}}}',
]) {
  addDirect(text, '');
  addDirect(text, '2.12.1');
}

for (const [name, value] of Object.entries(bases)) {
  const text = JSON.stringify(value);
  addNamed(name, text, '');
  addDirect(text, '2.12.1');
  const paths: Segment[][] = [];
  walk(value, [], paths);
  for (const p of paths) {
    if (p.length === 0) {
      addMutation(name, value, { op: 'set', path: ['__extra__'], value: true });
      continue;
    }
    const cur = getAt(value, p);
    const norm = normPath(p);
    const last = p[p.length - 1];
    const canRemove = typeof last === 'string';
    if (canRemove) {
      addMutation(name, value, { op: 'remove', path: p });
    }
    addMutation(name, value, { op: 'set', path: p, value: null });
    let wrong: Json = 'x';
    if (typeof cur === 'string') wrong = 123;
    else if (typeof cur === 'number') wrong = 'x';
    else if (typeof cur === 'boolean') wrong = 'x';
    else if (Array.isArray(cur)) wrong = 'x';
    else if (cur && typeof cur === 'object') wrong = 'x';
    addMutation(name, value, { op: 'set', path: p, value: wrong });
    if (typeof cur === 'string') {
      addMutation(name, value, { op: 'set', path: p, value: '' });
      if (cur !== '') addMutation(name, value, { op: 'set', path: p, value: `  ${cur}  ` });
      for (const limit of stringLimitsAt(norm)) {
        if (limit > 0) {
          addMutation(name, value, { op: 'set', path: p, value: 'a'.repeat(Math.max(0, limit - 1)) });
          addMutation(name, value, { op: 'set', path: p, value: 'a'.repeat(limit + 1) });
        }
      }
    } else if (typeof cur === 'number') {
      addMutation(name, value, { op: 'set', path: p, value: 0 });
      addMutation(name, value, { op: 'set', path: p, value: -1 });
      addMutation(name, value, { op: 'set', path: p, value: cur + 0.5 });
      addMutation(name, value, { op: 'set', path: p, value: 9007199254740992 });
      const lim = numberLimitsAt(norm);
      if (lim) {
        for (const side of [lim.min, lim.max]) {
          if (side === undefined) continue;
          addMutation(name, value, { op: 'set', path: p, value: side - 1 });
          addMutation(name, value, { op: 'set', path: p, value: side + 1 });
        }
      }
    } else if (typeof cur === 'boolean') {
      addMutation(name, value, { op: 'set', path: p, value: !cur });
    } else if (Array.isArray(cur)) {
      addMutation(name, value, { op: 'set', path: p, value: [] });
      if (cur.length > 0) addMutation(name, value, { op: 'dup', path: p });
      const lim = arrayLimitsAt(norm);
      if (lim) {
        if (lim.min !== undefined && lim.min > 0) {
          addMutation(name, value, { op: 'set', path: p, value: cur.slice(0, Math.max(0, lim.min - 1)) });
        }
        if (lim.max !== undefined) {
          const fill = cur.length > 0 ? clone(cur[0]) : 'x';
          const tooMany = clone(cur);
          while (tooMany.length < lim.max + 1) tooMany.push(clone(fill));
          addMutation(name, value, { op: 'set', path: p, value: tooMany });
        }
      }
    } else if (cur && typeof cur === 'object') {
      addMutation(name, value, { op: 'set', path: p, value: {} });
      addMutation(name, value, { op: 'set', path: [...p, '__extra__'], value: true });
    }
  }
  for (const p of paths) {
    const cur = getAt(value, p);
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
      addMutation(name, value, { op: 'set', path: [...p, '__extra__'], value: true });
    }
  }
}

for (const [, value] of Object.entries(bases)) {
  const c = clone(value);
  if (!plainObject(c)) continue;
  const openchamber = c.openchamber;
  if (!plainObject(openchamber)) continue;
  openchamber.engines = { openchamber: '9.9.9' };
  const text = JSON.stringify(c);
  addDirect(text, '2.12.1');
  addDirect(text, '');
  const c2 = clone(c);
  const openchamber2 = c2.openchamber;
  if (!plainObject(openchamber2)) continue;
  openchamber2.engines = { openchamber: '>=2.12.1' };
  addDirect(JSON.stringify(c2), '2.12.1');
  const c3 = clone(c);
  const openchamber3 = c3.openchamber;
  if (!plainObject(openchamber3)) continue;
  openchamber3.engines = { openchamber: '>=2.12.2' };
  addDirect(JSON.stringify(c3), '2.12.1');
}

writeFileSync(path.join(OUT_DIR, 'cases.jsonl'), cases.join('\n') + '\n');

const iconOut = buildIcons(guestIconPackSchema, guestIconPacksSchema);
writeFileSync(path.join(OUT_DIR, 'icons.jsonl'), iconOut.join('\n') + '\n');

const widgetOut = buildWidgets(guestInlineWidgetSchema);
writeFileSync(path.join(OUT_DIR, 'widgets.jsonl'), widgetOut.join('\n') + '\n');

const size = statSync(path.join(OUT_DIR, 'cases.jsonl')).size;
console.log(JSON.stringify({ cases: cases.length, bytes: size, icons: iconOut.length, widgets: widgetOut.length }));
