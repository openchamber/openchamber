import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

const itemStatusSchema = z.enum(['synced', 'dirty', 'deferred', 'conflict', 'skipped', 'needs-update', 'orphaned']);
export type ItemStatus = z.infer<typeof itemStatusSchema>;

const remoteSchema = z.object({
  version: z.number().int().min(0),
  q: z.number().int().min(1),
  digest: z.string(),
  deleted: z.boolean(),
  t: z.number().int().min(0),
  device: z.string(),
  generation: z.number().int().min(1).optional(),
});
export type RemoteRecord = z.infer<typeof remoteSchema>;

const itemStateSchema = z.object({
  oid: z.string(),
  scope: z.string(),
  remote: remoteSchema.nullable(),
  pendingRemote: remoteSchema.nullable(),
  baseHash: z.string().nullable(),
  localHash: z.string().nullable(),
  fingerprint: z.string().nullable(),
  revision: z.string().nullable(),
  status: itemStatusSchema,
  reason: z.string().nullable(),
  conflictLocalHash: z.string().nullable(),
  localT: z.number().int().min(0),
});
export type ItemState = z.infer<typeof itemStateSchema>;

const rejectedSchema = z.object({ oid: z.string(), reason: z.string(), at: z.number() });
export type RejectedObject = z.infer<typeof rejectedSchema>;

const storedNamespaceSchema = z.object({
  schemaVersion: z.literal(1),
  cursor: z.number().int().min(0),
  cutover: z.object({ generation: z.number().int().min(1), objects: z.record(z.string(), z.tuple([z.number(), z.string()])) }).nullable(),
  retired: z.boolean(),
  confirmedDeletes: z.string().nullable(),
  pausedDeletes: z.array(z.string()).optional(),
  items: z.array(z.tuple([z.string(), itemStateSchema])),
  rejected: z.array(rejectedSchema),
});
export type NamespaceState = Omit<z.infer<typeof storedNamespaceSchema>, 'items'> & { items: Record<string, ItemState> };

const engineStateSchema = z.object({
  deviceId: z.string(),
  incarnation: z.string(),
  hashKey: z.string(),
  firstSync: z.record(z.string(), z.object({ choice: z.enum(['account', 'local']), at: z.number() })),
  paused: z.boolean(),
});
export type EngineState = z.infer<typeof engineStateSchema>;

const journalSchema = z.object({
  round: z.string(),
  phase: z.enum(['apply', 'commit']),
  keys: z.array(z.string()),
  startedAt: z.number(),
  imports: z.array(z.tuple([z.string(), z.string()])).optional(),
});
export type Journal = z.infer<typeof journalSchema>;

export const keyedRecord = <Value>(entries: Iterable<[string, Value]> = []): Record<string, Value> => {
  const record: Record<string, Value> = Object.create(null);
  for (const [key, value] of entries) record[key] = value;
  return record;
};

export const emptyNamespaceState = (): NamespaceState => ({
  schemaVersion: 1, cursor: 0, cutover: null, retired: false, confirmedDeletes: null, pausedDeletes: [], items: keyedRecord(), rejected: [],
});


const keyspaceDirName = (keyspace: string): string => createHash('sha256').update(keyspace).digest('base64url').slice(0, 22);

export const writeFileDurable = async (target: string, content: Uint8Array | string): Promise<void> => {
  const directory = path.dirname(target);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${target}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  const handle = await fs.open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fs.rename(temporary, target);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
  if (process.platform !== 'win32') {
    const dirHandle = await fs.open(directory, 'r');
    try {
      await dirHandle.sync();
    } finally {
      await dirHandle.close();
    }
  }
};

const readOptional = async (file: string): Promise<Buffer | null> => {
  try {
    return await fs.readFile(file);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
};

const parseStored = <Schema extends z.ZodType>(file: string, text: Buffer, schema: Schema): z.output<Schema> => {
  const result = schema.safeParse(JSON.parse(text.toString('utf8')));
  if (!result.success) throw new Error(`Sync state file ${path.basename(file)} is not readable: ${result.error.issues[0]?.message ?? 'invalid'}`);
  return result.data;
};

export type SyncStateStore = ReturnType<typeof createSyncStateStore>;

export const createSyncStateStore = (dataDir: string, keyspace: string) => {
  const root = path.join(dataDir, 'account-sync', keyspaceDirName(keyspace));
  const namespaceDir = (namespace: string) => path.join(root, namespace);
  const engineFile = path.join(root, 'engine.json');

  return {
    root,
    async readEngine(): Promise<EngineState | null> {
      const text = await readOptional(engineFile);
      return text ? parseStored(engineFile, text, engineStateSchema) : null;
    },
    writeEngine: (state: EngineState) => writeFileDurable(engineFile, JSON.stringify(state)),
    newHashKey: () => randomBytes(32).toString('base64url'),
    async readNamespace(namespace: string): Promise<NamespaceState | null> {
      const file = path.join(namespaceDir(namespace), 'state.json');
      const text = await readOptional(file);
      if (!text) return null;
      const stored = parseStored(file, text, storedNamespaceSchema);
      return { ...stored, items: keyedRecord(stored.items) };
    },
    writeNamespace: (namespace: string, state: NamespaceState) =>
      writeFileDurable(path.join(namespaceDir(namespace), 'state.json'), JSON.stringify({ ...state, items: Object.entries(state.items) })),
    readBase: async (namespace: string, oid: string, hash: string) => readOptional(path.join(namespaceDir(namespace), 'base', `${oid}.${hash}`)),
    writeBase: (namespace: string, oid: string, hash: string, bytes: Uint8Array) =>
      writeFileDurable(path.join(namespaceDir(namespace), 'base', `${oid}.${hash}`), bytes),
    async pruneBases(namespace: string, touched: Set<string>, keep: Map<string, string | null>) {
      const dir = path.join(namespaceDir(namespace), 'base');
      const names = await fs.readdir(dir).catch(() => []);
      for (const name of names) {
        const [oid, hash] = name.split('.');
        if (!oid || hash === undefined || name.includes('.tmp-') || !touched.has(oid)) continue;
        if (keep.get(oid) !== hash) await fs.rm(path.join(dir, name), { force: true });
      }
    },
    readPending: async (namespace: string, oid: string) => readOptional(path.join(namespaceDir(namespace), 'pending', oid)),
    writePending: (namespace: string, oid: string, bytes: Uint8Array) => writeFileDurable(path.join(namespaceDir(namespace), 'pending', oid), bytes),
    removePending: (namespace: string, oid: string) => fs.rm(path.join(namespaceDir(namespace), 'pending', oid), { force: true }),
    async readJournal(namespace: string): Promise<Journal | null> {
      const file = path.join(namespaceDir(namespace), 'journal.json');
      const text = await readOptional(file);
      return text ? parseStored(file, text, journalSchema) : null;
    },
    writeJournal: (namespace: string, journal: Journal) => writeFileDurable(path.join(namespaceDir(namespace), 'journal.json'), JSON.stringify(journal)),
    clearJournal: (namespace: string) => fs.rm(path.join(namespaceDir(namespace), 'journal.json'), { force: true }),
    backupDir: (at: number) => path.join(dataDir, 'account-sync', `pre-sync-backup-${at}`),
  };
};
