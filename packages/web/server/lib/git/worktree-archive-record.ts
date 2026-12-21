import { z } from 'zod';

import { submoduleRecordsSchema, type SubmoduleRecord } from './worktree-archive-submodules.js';

export const WORKTREE_ARCHIVE_REF_PREFIX = 'refs/openchamber/archive/';
const WORKTREE_ARCHIVE_SUBJECT = 'OpenChamber worktree archive';
const WORKTREE_ARCHIVE_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

const worktreeArchiveIdSchema = z.string().trim().regex(WORKTREE_ARCHIVE_ID_PATTERN);

export const assertWorktreeArchiveId = <Id>(id: Id) => {
  const parsed = worktreeArchiveIdSchema.safeParse(id);
  if (!parsed.success) throw new Error('Invalid worktree archive id');
  return parsed.data;
};

export const sessionIdListSchema = z.array(z.unknown()).catch([])
  .transform((entries) => entries.flatMap((entry) => {
    const parsed = z.string().min(1).safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  }));

const worktreeArchiveRecordSchema = z.object({
  path: z.string().min(1),
  branch: z.string().catch(''),
  title: z.string().catch(''),
  archivedAt: z.number().finite().catch(0),
  sessionIds: sessionIdListSchema,
});

type WorktreeArchiveRecord = z.infer<typeof worktreeArchiveRecordSchema>;

const readMessageJson = (message: string) => {
  const text = String(message || '');
  if (!text.startsWith(WORKTREE_ARCHIVE_SUBJECT)) return null;
  try {
    return JSON.parse(text.slice(WORKTREE_ARCHIVE_SUBJECT.length).trim());
  } catch {
    return null;
  }
};

export const parseWorktreeArchiveMessage = (message: string) => worktreeArchiveRecordSchema.safeParse(readMessageJson(message)).data ?? null;

export const parseArchivedSubmodules = (message: string) => {
  const parsed = z.object({ submodules: submoduleRecordsSchema.optional() }).safeParse(readMessageJson(message));
  if (!parsed.success) throw new Error('The archive\'s submodule record is unreadable');
  return parsed.data.submodules ?? [];
};

export const formatWorktreeArchiveMessage = (record: WorktreeArchiveRecord, submodules: SubmoduleRecord[] = []) => (
  `${WORKTREE_ARCHIVE_SUBJECT}\n\n${JSON.stringify(submodules.length > 0 ? { ...record, submodules } : record)}`
);
