import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { isMissingFileError } from '../shared/file-errors.js';
import type * as State from '../../../contracts/lib/account-sync/state-store.js';

const text = z.string();
const maybeText = text.nullable();
const counter = z.number().int().min(0);
const positive = z.number().int().min(1);
const remote = z.object({
  version: counter, q: positive, digest: text, deleted: z.boolean(), t: counter, device: text, generation: positive.optional(),
}).nullable();
const item = z.object({
  oid: text, scope: text, remote, pendingRemote: remote, baseHash: maybeText, localHash: maybeText,
  fingerprint: maybeText, revision: maybeText,
  status: z.enum(['synced', 'dirty', 'deferred', 'conflict', 'skipped', 'needs-update', 'orphaned']),
  reason: maybeText, conflictLocalHash: maybeText, localT: counter,
});
const namespace = z.object({
  schemaVersion: z.literal(1), cursor: counter,
  cutover: z.object({ generation: positive, objects: z.record(text, z.tuple([z.number(), text])) }).nullable(),
  retired: z.boolean(), confirmedDeletes: maybeText, pausedDeletes: text.array().optional(),
  items: z.tuple([text, item]).array(), rejected: z.object({ oid: text, reason: text, at: z.number() }).array(),
});
const engine = z.object({
  deviceId: text, incarnation: text, hashKey: text,
  firstSync: z.record(text, z.object({ choice: z.enum(['account', 'local']), at: z.number() })), paused: z.boolean(),
});
const journal = z.object({
  round: text, phase: z.enum(['apply', 'commit']), keys: text.array(), startedAt: z.number(),
  imports: z.tuple([text, text]).array().optional(),
});
export function keyedRecord<T>(entries: Iterable<[string, T]> = []): Record<string, T> {
  return Object.assign(Object.create(null), Object.fromEntries(entries));
}
export const emptyNamespaceState: typeof State.emptyNamespaceState = () => ({
  schemaVersion: 1, cursor: 0, cutover: null, retired: false, confirmedDeletes: null,
  pausedDeletes: [], items: keyedRecord(), rejected: [],
});

export const writeFileDurable: typeof State.writeFileDurable = async (target, bytes) => {
  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = `${target}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  const file = await fs.open(tmp, 'wx', 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally { await file.close(); }
  try { await fs.rename(tmp, target); } catch (error) {
    await fs.rm(tmp, { force: true });
    throw error;
  }
  if (process.platform !== 'win32') {
    const folder = await fs.open(dir, 'r');
    try { await folder.sync(); } finally { await folder.close(); }
  }
};
async function optional(file: string) {
  try { return await fs.readFile(file); } catch (error) {
    if (error instanceof Error && isMissingFileError(error)) return null;
    throw error;
  }
}
async function parse<S extends z.ZodType>(file: string, schema: S): Promise<z.output<S> | null> {
  const bytes = await optional(file);
  if (!bytes) return null;
  const result = schema.safeParse(JSON.parse(bytes.toString()));
  if (result.success) return result.data;
  throw new Error(`Sync state file ${path.basename(file)} is not readable: ${result.error.issues[0]?.message ?? 'invalid'}`);
}

export const createSyncStateStore: typeof State.createSyncStateStore = (dataDir, keyspace) => {
  const base = path.join(dataDir, 'account-sync');
  const root = path.join(base, createHash('sha256').update(keyspace).digest('base64url').slice(0, 22));
  const engineFile = path.join(root, 'engine.json');
  const stateFile = (ns: string) => path.join(root, ns, 'state.json');
  const journalFile = (ns: string) => path.join(root, ns, 'journal.json');
  const pending = (ns: string, id: string) => path.join(root, ns, 'pending', id);
  const snapshot = (ns: string, id: string, hash: string) => path.join(root, ns, 'base', `${id}.${hash}`);
  return {
    root,
    readEngine: () => parse(engineFile, engine),
    writeEngine: state => writeFileDurable(engineFile, JSON.stringify(state)),
    newHashKey: () => randomBytes(32).toString('base64url'),
    async readNamespace(ns) {
      const state = await parse(stateFile(ns), namespace);
      return state && { ...state, items: keyedRecord(state.items) };
    },
    writeNamespace: (ns, state) => writeFileDurable(stateFile(ns), JSON.stringify({ ...state, items: Object.entries(state.items) })),
    readBase: (ns, id, hash) => optional(snapshot(ns, id, hash)),
    writeBase: (ns, id, hash, bytes) => writeFileDurable(snapshot(ns, id, hash), bytes),
    async pruneBases(ns, touched, keep) {
      const dir = path.join(root, ns, 'base');
      for (const name of await fs.readdir(dir).catch(() => [])) {
        const [id, hash] = name.split('.');
        if (id && hash !== undefined && !name.includes('.tmp-') && touched.has(id) && keep.get(id) !== hash) {
          await fs.rm(path.join(dir, name), { force: true });
        }
      }
    },
    readPending: (ns, id) => optional(pending(ns, id)),
    writePending: (ns, id, bytes) => writeFileDurable(pending(ns, id), bytes),
    removePending: (ns, id) => fs.rm(pending(ns, id), { force: true }),
    readJournal: ns => parse(journalFile(ns), journal),
    writeJournal: (ns, data) => writeFileDurable(journalFile(ns), JSON.stringify(data)),
    clearJournal: ns => fs.rm(journalFile(ns), { force: true }),
    backupDir: at => path.join(base, `pre-sync-backup-${at}`),
  };
};
