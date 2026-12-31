import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { binding } from '../../native.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { isRecord, isString } from '../shared/object-guards.js';
import { PROMPT_VERSION, WALKTHROUGH_VERSION } from './schema.js';
import type * as API from '../../../contracts/lib/walkthrough/store.js';
import type { ReadContext } from './contracts.js';
import type { ModelJson } from './schema.js';

type Entry = ReturnType<typeof API.readCachedWalkthrough>;
type Pointer = ReturnType<typeof API.readPointer>;
type CacheKey = typeof API.buildCacheKey;
type CacheFile = { full: string; size: number; atime: number };

const WALKTHROUGH_DIR = path.join(openChamberDataDir(), 'walkthroughs');
const ENTRIES_DIR = path.join(WALKTHROUGH_DIR, 'entries');
const POINTERS_DIR = path.join(WALKTHROUGH_DIR, 'pointers');
const MAX_ENTRIES = 200;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const PRUNE_LIMIT = 500;

const cacheKeyOf = binding<(input: Parameters<CacheKey>[0], version: number, prompt: number) => string>('walkthrough.cacheKey');
const pointerId = binding<(repoRoot: string, sourceKey: string, context?: ReadContext) => string>('walkthrough.pointer');
const validEntry = binding<(value: ModelJson, version: number) => Entry>('walkthrough.entry');
const validPointer = binding<(value: ModelJson, context?: ReadContext) => Pointer>('walkthrough.pointed');
const evict = binding<(files: CacheFile[], remove: (file: string) => boolean, count: number, bytes: number) => void>('walkthrough.evict');
export const canonicalReadContext = binding<typeof API.canonicalReadContext>('walkthrough.context');
export const buildCacheKey: CacheKey = input => cacheKeyOf(input, WALKTHROUGH_VERSION, PROMPT_VERSION);

const entryPath = (key: string) => path.join(ENTRIES_DIR, `${key}.json`);
const pointerPath = (repoRoot: string, sourceKey: string, context?: ReadContext) =>
  path.join(POINTERS_DIR, `${pointerId(repoRoot, sourceKey, context)}.json`);

function remove(file: string) {
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

function write<Value extends object>(file: string, value: Value) {
  let step = 'create store directory';
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    step = 'write store file';
    fs.writeFileSync(temporary, JSON.stringify(value), 'utf8');
    fs.renameSync(temporary, file);
    return true;
  } catch (error) {
    console.error(`[walkthrough] failed to ${step}:`, (error instanceof Error && error.message) || error);
    if (step === 'write store file') remove(temporary);
    return false;
  }
}

function read(file: string): ModelJson {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= MAX_FILE_BYTES ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
}

function describeFile(name: string): CacheFile[] {
  const full = path.join(ENTRIES_DIR, name);
  try {
    const { size, atimeMs: atime } = fs.statSync(full);
    return [{ full, size, atime }];
  } catch {
    return [];
  }
}

function evictEntries() {
  let names;
  try {
    names = fs.readdirSync(ENTRIES_DIR);
  } catch {
    return;
  }
  evict(names.filter(name => name.endsWith('.json')).flatMap(describeFile), remove, MAX_ENTRIES, MAX_TOTAL_BYTES);
}

export const readCachedWalkthrough: typeof API.readCachedWalkthrough = key => validEntry(read(entryPath(key)), WALKTHROUGH_VERSION);
export const writeCachedWalkthrough: typeof API.writeCachedWalkthrough = (key, entry) => {
  const written = write(entryPath(key), { walkthroughVersion: WALKTHROUGH_VERSION, ...entry });
  if (written) evictEntries();
  return written;
};
export const readPointer: typeof API.readPointer = (repoRoot, sourceKey, context) =>
  validPointer(read(pointerPath(repoRoot, sourceKey, context)), context);
export const writePointer: typeof API.writePointer = (repoRoot, sourceKey, pointer, context) =>
  write(pointerPath(repoRoot, sourceKey, context), context ? { ...pointer, readContext: canonicalReadContext(context) } : { ...pointer });

async function pruned(file: string) {
  try {
    const value: ModelJson = JSON.parse(await fsp.readFile(file, 'utf8'));
    const root = isRecord(value) && value.repoRoot;
    if (!isString(root) || !root) return false;
    const missing = await fsp.stat(root).then(() => false, error => error?.code === 'ENOENT');
    if (missing) await fsp.unlink(file);
    return missing;
  } catch {
    return false;
  }
}

export const pruneMissingRepositories: typeof API.pruneMissingRepositories = async () => {
  const names = await fsp.readdir(POINTERS_DIR).catch(() => []);
  let removed = 0;
  for (const name of names.filter(name => name.endsWith('.json')).slice(0, PRUNE_LIMIT)) {
    if (await pruned(path.join(POINTERS_DIR, name))) removed += 1;
  }
  return removed;
};

export const __testing = { WALKTHROUGH_DIR, ENTRIES_DIR, POINTERS_DIR, MAX_ENTRIES, MAX_TOTAL_BYTES };
