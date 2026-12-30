import { z } from 'zod';
import { isMissingFileError } from '../shared/file-errors.js';
import { pageSnapshot, parseStoredJson } from './json-file.js';
import type { JsonValue, ShareStoreOptions } from './contracts.js';

const DIRECTORY_NAME = 'received-pages';
const FILE_VERSION = 1;
const RECEIVED_ID_PATTERN = /^r[pa]_[0-9a-f]{32}$/;
const MAX_RECEIVED = 100;

const MAX_SOURCE_LENGTH = 200_000;

const planStepSchema = z.object({ id: z.string(), title: z.string(), detail: z.string().nullable() });

const sourceSchema = z.object({
  format: z.enum(['ui', 'html', 'message', 'plan']),
  text: z.string(),
  summary: z.string().nullable(),
  steps: z.array(planStepSchema).optional(),
});

const documentSchema = z.object({
  v: z.literal(1),
  title: z.string().catch(''),
  html: z.string(),
  source: z.object({
    format: z.enum(['ui', 'html', 'message', 'plan']),
    text: z.string(),
    summary: z.string().nullish().transform((value) => value || null),
    steps: z.array(planStepSchema).max(60).optional(),
  }).nullish().catch(null),
});

export const readReceivedDocument = (value: JsonValue) => {
  const { title, html, source } = documentSchema.parse(value);
  if (!source) return { title: title.trim() || null, html, source: null };
  const kept: z.infer<typeof sourceSchema> = { format: source.format, text: source.text.slice(0, MAX_SOURCE_LENGTH), summary: source.summary ? source.summary.slice(0, 500) : null };
  if (source.steps) kept.steps = source.steps;
  return { title: title.trim() || null, html, source: kept };
};

const accountPageSchema = z.object({
  ownAccountId: z.string().min(1),
  deviceId: z.string().min(1),
  fromAccountId: z.string().min(1),
  senderLabel: z.string(),
  contact: z.enum(['confirmed', 'unconfirmed', 'keys-changed']),
  pageKey: z.string().min(1),
  context: z.string().min(1),
  manifest: z.string().min(1),
});

const receivedSchema = z.object({
  version: z.literal(FILE_VERSION),
  id: z.string().regex(RECEIVED_ID_PATTERN),
  base: z.string().min(1),
  shareId: z.string().min(1),
  host: z.string().min(1),
  linkKey: z.string(),
  secrets: z.object({ auth: z.string().min(1), enc: z.string().min(1) }).nullable(),
  createdAt: z.number(),
  archivedAt: z.number().nullish(),
  updatedAt: z.number(),
  status: z.enum(['open', 'locked', 'answered', 'expired', 'cancelled', 'missing']),
  kind: z.string().nullable(),
  wantsAnswer: z.boolean(),
  expiresAt: z.number().nullable(),
  attemptsLeft: z.number().nullable(),
  title: z.string().nullable(),
  source: sourceSchema.nullable(),
  answer: z.object({ summary: z.string(), data: z.unknown(), submittedAt: z.number() }).nullable(),
  via: z.enum(['link', 'account']).optional(),
  account: accountPageSchema.nullable().optional(),
});

export type ReceivedPage = z.infer<typeof receivedSchema>;

export const receivedAccountPageId = (crypto: typeof import('node:crypto'), receiver: { accountId: string; deviceId: string }, base: string, shareId: string) => (
  `ra_${crypto.createHash('sha256').update(`account\u0000${receiver.accountId}\u0000${receiver.deviceId}\u0000${base}\u0000${shareId}`).digest('hex').slice(0, 32)}`
);

export const receivedPageId = (crypto: typeof import('node:crypto'), base: string, shareId: string) => (
  `rp_${crypto.createHash('sha256').update(`${base}\u0000${shareId}`).digest('hex').slice(0, 32)}`
);

export const createReceivedPageStore = ({ fsPromises, path, dataDir, now = Date.now }: ShareStoreOptions) => {
  const directory = path.join(dataDir, DIRECTORY_NAME);
  const records = new Map<string, ReceivedPage>();
  let loadPromise: Promise<void> | null = null;
  let writeChain = Promise.resolve();

  const jsonFile = (id: string) => path.join(directory, `${id}.json`);
  const htmlFile = (id: string) => path.join(directory, `${id}.html`);

  const readAll = async () => {
    let names;
    try {
      names = await fsPromises.readdir(directory);
    } catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const filePath = path.join(directory, name);
      const raw = await fsPromises.readFile(filePath, 'utf8');
      const parsed = parseStoredJson(raw, receivedSchema);
      if (parsed.success) {
        records.set(parsed.data.id, parsed.data);
      } else {
        const aside = `${filePath}.corrupt-${now()}`;
        await fsPromises.rename(filePath, aside).catch(() => undefined);
        console.warn(`[received-pages] record ${name} was unreadable and moved to ${aside}`);
      }
    }
  };

  const load = () => {
    loadPromise ??= readAll().catch((error) => {
      loadPromise = null;
      throw error;
    });
    return loadPromise;
  };

  const writeAtomic = async (target: string, content: string) => {
    await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = `${target}.${process.pid}.tmp`;
    await fsPromises.writeFile(temporary, content, { encoding: 'utf8', mode: 0o600 });
    await fsPromises.rename(temporary, target);
  };

  const enqueue = (task: () => Promise<void>) => {
    const run = writeChain.then(task);
    writeChain = run.catch(() => undefined);
    return run;
  };

  const prune = async (saved: ReceivedPage) => {
    const viaOf = (record: ReceivedPage) => record.via ?? 'link';
    const sameKind = [...records.values()].filter((record) => viaOf(record) === viaOf(saved));
    const oldest = sameKind
      .filter((record) => record.id !== saved.id)
      .sort((left, right) => left.updatedAt - right.updatedAt);
    for (const record of oldest.slice(0, Math.max(0, sameKind.length - MAX_RECEIVED))) {
      records.delete(record.id);
      await fsPromises.rm(jsonFile(record.id), { force: true });
      await fsPromises.rm(htmlFile(record.id), { force: true });
    }
  };

  const save = async (record: ReceivedPage, archive?: { archivedAt: number | null }) => {
    const snapshot = pageSnapshot(receivedSchema.parse(record));
    await load();
    return enqueue(async () => {
      if (archive && records.get(record.id) !== record) throw new Error('The received page is no longer available');
      await writeAtomic(jsonFile(record.id), snapshot(archive ? archive.archivedAt : record.archivedAt));
      if (archive) record.archivedAt = archive.archivedAt;
      records.set(record.id, record);
      await prune(record).catch((error) => {
        console.warn('[received-pages] failed to prune records:', error?.message ?? error);
      });
    });
  };

  const saveDocument = async (id: string, html: string) => {
    await load();
    return enqueue(() => writeAtomic(htmlFile(id), html));
  };

  const readDocument = async (id: string) => {
    try {
      return await fsPromises.readFile(htmlFile(id), 'utf8');
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw error;
    }
  };

  const get = async (id: string) => {
    await load();
    return records.get(id) ?? null;
  };

  const list = async () => {
    await load();
    return [...records.values()];
  };

  const remove = async (id: string) => {
    await load();
    return enqueue(async () => {
      records.delete(id);
      await fsPromises.rm(jsonFile(id), { force: true });
      await fsPromises.rm(htmlFile(id), { force: true });
    });
  };

  return { load, save, saveDocument, readDocument, get, list, remove };
};
