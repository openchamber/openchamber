import fs from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { requestedDirectories } from '../upstreams/forwarder.js';
import { SpaceError } from './errors.js';
import { failureProperty as field } from './failure.js';
import { archivedChatOf, chatIdSchema } from './space-opencode.js';
import type { createSpaceArchive as Create, ListedArchiveChat } from '../../../contracts/lib/spaces/space-archive.js';
export type { ListedArchiveChat, ArchiveChatSource, SaveArchiveChats, SpaceArchiveOptions } from '../../../contracts/lib/spaces/space-archive.js';

export const ARCHIVE_MAX_CHATS = 1000;
const saved = z.object({
  version: z.literal(1), spaceId: z.string().regex(/^[a-f0-9]{12}$/), name: z.string().max(200),
  projectDirectory: z.string().nullable(), archivedAt: z.number().int().nonnegative(), chats: z.array(chatIdSchema),
});
type Entry = Omit<z.infer<typeof saved>, 'name'> & { name: unknown };
const shownTitle = z.string().trim().min(1).transform(title => title.slice(0, 200));
const routedChat = binding<(path: string) => string | null>('isolated.chatRoute');
const importOrder = binding<(parents: [string, string | null][]) => string[]>('isolated.chatOrder');
const summary = <Cause>(error: Cause) => field(error, 'code') ?? field(error, 'message') ?? error;
const importSummary = <Cause>(error: Cause) => field(error, 'status') ?? summary(error);
const isChat = (chat: ListedArchiveChat): chat is ListedArchiveChat & { id: string } => chatIdSchema.safeParse(chat.id).success;

export const createSpaceArchive: typeof Create = ({ dataDir, hostOpenCode, logger = console, now = Date.now }) => {
  const root = join(dataDir, 'spaces', 'archive');
  const directoryOf = (id: string) => join(root, id);
  const entries = new Map<string, Entry>();
  let locked = new Set<string>();
  const relock = () => { locked = new Set(Array.from(entries.values()).flatMap(entry => entry.chats)); };
  let names: string[] = [];
  try { names = fs.readdirSync(root); }
  catch (error) { if (field(error, 'code') !== 'ENOENT') logger.warn?.(`[spaces] the chat archive could not be read: ${summary(error)}`); }
  for (const name of names.filter(file => file.endsWith('.json'))) {
    try {
      const entry = saved.parse(JSON.parse(fs.readFileSync(join(root, name), 'utf8')));
      entries.set(entry.spaceId, entry);
    } catch (error) { logger.warn?.(`[spaces] an archive entry could not be read: ${name}: ${field(error, 'code') ?? 'malformed'}`); }
  }
  relock();

  function write(entry: Entry) {
    const file = `${directoryOf(entry.spaceId)}.json`;
    if (entry.chats.length) {
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      const next = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(next, `${JSON.stringify(entry, null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(next, file);
      entries.set(entry.spaceId, entry);
    } else {
      fs.rmSync(file, { force: true });
      entries.delete(entry.spaceId);
    }
    relock();
  }
  function isUnderRoot(directory: string) {
    const path = resolve(directory);
    return path === root || path.startsWith(root + sep);
  }
  function decode(id: string) {
    try { return decodeURIComponent(id); } catch { return id; }
  }

  return {
    directoryOf,
    isArchivedChat: id => locked.has(id),
    listArchives: () => Array.from(entries.values(), ({ spaceId, name, projectDirectory, archivedAt }) =>
      ({ spaceId, name, projectDirectory, directory: directoryOf(spaceId), archivedAt })),
    guard(req, res, next) {
      const { method, path } = req;
      if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
      if (method === 'POST' && /^\/api\/session\/?$/i.test(path)) {
        const directories = requestedDirectories(req, new URL(req.originalUrl ?? req.url ?? path ?? '/', 'http://archive'));
        if (directories.some(directory => directory !== '' && isUnderRoot(directory))) {
          res.status(409).json({ code: 'archive_directory_read_only', message: 'This folder holds the chats of a deleted space. Start the chat in a project.' });
          return;
        }
      }
      const id = method === 'DELETE' && /^\/api\/session\/[^/]+$/i.test(path) ? null : routedChat(path);
      if (id === null || !locked.has(decode(id))) return next();
      res.status(409).json({ code: 'archived_chat_read_only', message: 'This chat belongs to a deleted space and is read-only.' });
    },
    async saveChats({ spaceId, name, projectDirectory, source, allowUnsaved }) {
      const deadline = now() + 1800000;
      const earlier = entries.get(spaceId)?.chats ?? [];
      const tooLarge: string[] = [];
      let failed = 0;
      const listed = await source.listChats().catch(error => {
        logger.warn?.(`[spaces] the chats of space ${spaceId} could not be listed: ${summary(error)}`);
        return null;
      });
      const refusal = () => new SpaceError('chats_not_saved', `The chats of "${name}" could not be saved.`, { name, tooLarge, failed, listed: listed !== null });
      if (!listed) {
        if (allowUnsaved) return { saved: 0, tooLarge, failed, listed: false };
        throw refusal();
      }
      const chats = listed.chats.filter(isChat);
      const chosen = chats.slice(0, ARCHIVE_MAX_CHATS);
      failed = listed.chats.length - chosen.length + (listed.complete ? 0 : 1);
      if (failed && !allowUnsaved) throw refusal();

      const incoming = join(root, `.incoming-${spaceId}`);
      fs.rmSync(incoming, { recursive: true, force: true });
      fs.mkdirSync(incoming, { recursive: true, mode: 0o700 });
      try {
        const parents = new Map<string, string | null>();
        for (const { id, title } of chosen) {
          if (now() > deadline) { failed++; continue; }
          try {
            const chat = await source.exportChat(id);
            fs.writeFileSync(join(incoming, `${id}.json`), JSON.stringify(chat), { mode: 0o600 });
            parents.set(id, chat.info.parentID ?? null);
          } catch (error) {
            if (field(error, 'code') === 'chat_too_large') tooLarge.push(shownTitle.safeParse(title).data ?? id);
            else failed++;
            logger.warn?.(`[spaces] chat ${id} of space ${spaceId} was not taken out: ${summary(error)}`);
          }
        }
        if (!allowUnsaved && (failed || tooLarge.length)) throw refusal();
        const order = importOrder(Array.from(parents));
        const directory = directoryOf(spaceId);
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        const archivedAt = now();
        const remember = (ids: string[]) => write({ version: 1, spaceId, name, projectDirectory, archivedAt, chats: [...new Set(earlier.concat(ids))] });
        remember(order);
        const added: string[] = [];
        const kept: string[] = [];
        const missing = new Set<string>();
        for (const id of order) {
          const parent = parents.get(id) ?? null;
          if (parent !== null && missing.has(parent)) { missing.add(id); failed++; continue; }
          try {
            const chat = JSON.parse(fs.readFileSync(join(incoming, `${id}.json`), 'utf8'));
            await hostOpenCode.importChat(archivedChatOf(chat, { directory, archivedAt, keepParent: parent !== null && parents.has(parent) }));
            added.push(id);
            kept.push(id);
          } catch (error) {
            if (field(error, 'status') === 409 && earlier.includes(id)) { kept.push(id); continue; }
            missing.add(id);
            failed++;
            logger.warn?.(`[spaces] chat ${id} of space ${spaceId} was not imported: ${importSummary(error)}`);
            if (!allowUnsaved) break;
          }
        }
        if (missing.size && !allowUnsaved) {
          for (const id of added.reverse()) await hostOpenCode.removeChat(id).catch(error => {
            logger.warn?.(`[spaces] imported chat ${id} could not be taken back: ${importSummary(error)}`);
          });
          remember([]);
          throw refusal();
        }
        remember(kept);
        return { saved: kept.length, tooLarge, failed, listed: true };
      } finally { fs.rmSync(incoming, { recursive: true, force: true }); }
    },
  };
};
