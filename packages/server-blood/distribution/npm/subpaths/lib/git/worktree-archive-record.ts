import { z } from 'zod';
import { binding } from '../../native.js';
import { submoduleRecordsSchema } from '../../git-archive-schema.js';

type API = typeof import('../../../contracts/lib/git/worktree-archive-record.js');
export const WORKTREE_ARCHIVE_REF_PREFIX = 'refs/openchamber/archive/';
const subject = 'OpenChamber worktree archive';
const id = z.string().trim().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const assertWorktreeArchiveId: API['assertWorktreeArchiveId'] = value => {
  const parsed = id.safeParse(value);
  if (!parsed.success) throw new Error('Invalid worktree archive id');
  return parsed.data;
};
const sessions = binding<(input: unknown[]) => string[]>('git.archiveSessions');
export const sessionIdListSchema = z.array(z.unknown()).catch([]).transform(entries => sessions(entries));
const record = z.object({
  path: z.string().min(1), branch: z.string().catch(''), title: z.string().catch(''),
  archivedAt: z.number().finite().catch(0), sessionIds: sessionIdListSchema,
});
const modules = z.object({ submodules: submoduleRecordsSchema.optional() });
function decode<T>(message: string, schema: z.ZodType<T>): T | null {
  const value = String(message || '');
  if (!value.startsWith(subject)) return null;
  let data: unknown;
  try { data = JSON.parse(value.slice(subject.length).trim()); }
  catch { return null; }
  return schema.safeParse(data).data ?? null;
}
export const parseWorktreeArchiveMessage: API['parseWorktreeArchiveMessage'] = message =>
  decode(message, record);
export const parseArchivedSubmodules: API['parseArchivedSubmodules'] = message => {
  const result = decode(message, modules);
  if (!result) throw new Error("The archive's submodule record is unreadable");
  return result.submodules ?? [];
};
export const formatWorktreeArchiveMessage: API['formatWorktreeArchiveMessage'] = (data, submodules = []) =>
  `${subject}\n\n${JSON.stringify(submodules.length ? { ...data, submodules } : data)}`;
