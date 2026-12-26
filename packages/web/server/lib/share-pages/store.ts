import { z } from 'zod';
import { isMissingFileError } from '../shared/file-errors.js';
import { pageSnapshot, parseStoredJson } from './json-file.js';
import type { ShareStoreOptions } from './contracts.js';

const DIRECTORY_NAME = 'share-pages';
const FILE_VERSION = 1;
const GROUP_ID_PATTERN = /^sp_[0-9a-f]{32}$/;
const MAX_GROUPS = 100;
const FINAL_STATUSES = new Set(['answered', 'expired', 'cancelled', 'failed']);

const isFinished = (group: ShareGroup) => group.recipients.every((recipient) => (
  FINAL_STATUSES.has(recipient.status) && (recipient.delivery === null || recipient.delivery.delivered)
));

const accountRecipientSchema = z.object({
  ownAccountId: z.string().nullable(),
  contactAccountId: z.string().nullable(),
  shareId: z.string().nullable(),
  pageKey: z.string().nullable(),
  context: z.string().nullable(),
  manifest: z.string().nullable(),
  wrappedDeviceIds: z.array(z.string()),
  wraps: z.record(z.string(), z.string()),
  signature: z.string().nullable(),
  posted: z.boolean(),
  attempted: z.boolean(),
  sealedOnDisk: z.boolean(),
  confirm: z.object({ reason: z.enum(['first-contact', 'keys-changed']) }).nullish(),
});

const withdrawingSchema = z.object({
  shareId: z.string().min(1),
  ownAccountId: z.string().min(1),
  contactAccountId: z.string().min(1),
  pageKey: z.string().min(1),
  context: z.string().min(1),
  manifest: z.string().min(1),
  wrappedDeviceIds: z.array(z.string()),
  deadline: z.number(),
});

export const planStepSchema = z.object({ id: z.string(), title: z.string(), detail: z.string().nullable() });

export const documentSourceSchema = z.object({
  format: z.enum(['ui', 'html', 'message', 'plan']),
  text: z.string(),
  summary: z.string().nullable(),
  steps: z.array(planStepSchema).optional(),
});

const recipientSchema = z.object({
  recipientId: z.string().min(1),
  label: z.string().min(1),
  pin: z.string().regex(/^\d{6}$/),
  linkKey: z.string().min(1),
  shareId: z.string().nullable(),
  url: z.string().nullable(),
  status: z.enum(['draft', 'preparing', 'confirm', 'no-account', 'open', 'locked', 'answered', 'expired', 'cancelled', 'failed']),
  opens: z.array(z.number()),
  answeredAt: z.number().nullable(),
  answer: z.object({
    summary: z.string(), data: z.unknown(), submittedAt: z.number().nullable(),
    via: z.enum(['link', 'account']).optional(),
  }).nullable(),
  delivery: z.object({ messageId: z.string(), delivered: z.boolean() }).nullable(),
  relayClosed: z.boolean(),
  error: z.string().nullable(),
  sentAt: z.number().optional(),
  expiresAt: z.number().optional(),
  dismissed: z.boolean().optional(),
  reached: z.boolean().optional(),
  via: z.enum(['link', 'account']).optional(),
  email: z.string().nullable().optional(),
  account: accountRecipientSchema.nullable().optional(),
  withdrawing: z.array(withdrawingSchema).optional(),
}).transform((recipient) => {
  if (recipient.status === 'confirm' && recipient.account?.confirm?.reason === 'first-contact') {
    return { ...recipient, status: 'no-account' as const };
  }
  return recipient;
});

const groupSchema = z.object({
  version: z.literal(FILE_VERSION),
  id: z.string().regex(GROUP_ID_PATTERN),
  sessionId: z.string().min(1),
  callId: z.string().min(1),
  title: z.string(),
  kind: z.enum(['questionnaire', 'page', 'message', 'plan']),
  expectAnswer: z.boolean(),
  summary: z.string().nullable(),
  createdAt: z.number(),
  archivedAt: z.number().nullish(),
  expiresAt: z.number(),
  relayBase: z.string().min(1),
  documentState: z.enum(['preparing', 'ready']),
  documentSource: documentSourceSchema.nullable().optional(),
  message: z.string().nullable().optional(),
  plan: z.array(planStepSchema).nullable().optional(),
  recipients: z.array(recipientSchema).min(1),
});

export type ShareGroup = z.infer<typeof groupSchema>;

export const shareGroupId = (crypto: typeof import('node:crypto'), sessionId: string, callId: string) => (
  `sp_${crypto.createHash('sha256').update(`${sessionId}\u0000${callId}`).digest('hex').slice(0, 32)}`
);

export const createSharePageStore = ({ fsPromises, path, dataDir, now = Date.now }: ShareStoreOptions) => {
  const directory = path.join(dataDir, DIRECTORY_NAME);
  const groups = new Map<string, ShareGroup>();
  let loadPromise: Promise<void> | null = null;
  let writeChain = Promise.resolve();

  const jsonFile = (id: string) => path.join(directory, `${id}.json`);
  const htmlFile = (id: string) => path.join(directory, `${id}.html`);
  const sealedFile = (id: string, recipientId: string) => path.join(directory, `${id}.${recipientId.replace(/[^A-Za-z0-9_-]/g, '')}.sealed`);

  const readAll = async () => {
    let names;
    try {
      names = await fsPromises.readdir(directory);
    } catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }
    for (const name of names) {
      if (!name.startsWith('sp_') || !name.endsWith('.json')) continue;
      const filePath = path.join(directory, name);
      const raw = await fsPromises.readFile(filePath, 'utf8');
      const parsed = parseStoredJson(raw, groupSchema);
      if (parsed.success) {
        groups.set(parsed.data.id, parsed.data);
      } else {
        const aside = `${filePath}.corrupt-${now()}`;
        await fsPromises.rename(filePath, aside).catch(() => undefined);
        console.warn(`[share-pages] group file ${name} was unreadable and moved to ${aside}`);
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

  const prune = async (savedId: string) => {
    const finished = [...groups.values()]
      .filter((group) => group.id !== savedId && isFinished(group))
      .sort((left, right) => left.createdAt - right.createdAt);
    for (const group of finished.slice(0, Math.max(0, groups.size - MAX_GROUPS))) {
      groups.delete(group.id);
      await fsPromises.rm(jsonFile(group.id), { force: true });
      await fsPromises.rm(htmlFile(group.id), { force: true });
      for (const recipient of group.recipients) await fsPromises.rm(sealedFile(group.id, recipient.recipientId), { force: true });
    }
  };

  const save = async (group: ShareGroup, archive?: { archivedAt: number | null }) => {
    const snapshot = pageSnapshot(groupSchema.parse(group));
    await load();
    return enqueue(async () => {
      if (archive && groups.get(group.id) !== group) throw new Error('The shared page is no longer available');
      await writeAtomic(jsonFile(group.id), snapshot(archive ? archive.archivedAt : group.archivedAt));
      if (archive) group.archivedAt = archive.archivedAt;
      groups.set(group.id, group);
      await prune(group.id).catch((error) => {
        console.warn('[share-pages] failed to prune groups:', error?.message ?? error);
      });
    });
  };

  const saveDocument = async (id: string, html: string) => {
    await load();
    return enqueue(() => writeAtomic(htmlFile(id), html));
  };

  const saveSealed = async (id: string, recipientId: string, blob: Uint8Array) => {
    await load();
    return enqueue(async () => {
      await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
      const target = sealedFile(id, recipientId);
      const temporary = `${target}.${process.pid}.tmp`;
      await fsPromises.writeFile(temporary, blob, { mode: 0o600 });
      await fsPromises.rename(temporary, target);
    });
  };

  const readSealed = async (id: string, recipientId: string) => {
    try {
      return new Uint8Array(await fsPromises.readFile(sealedFile(id, recipientId)));
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw error;
    }
  };

  const removeSealed = (id: string, recipientId: string) => enqueue(() => fsPromises.rm(sealedFile(id, recipientId), { force: true }));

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
    return groups.get(id) ?? null;
  };

  const list = async () => {
    await load();
    return [...groups.values()];
  };

  return { load, save, saveDocument, readDocument, saveSealed, readSealed, removeSealed, get, list };
};
