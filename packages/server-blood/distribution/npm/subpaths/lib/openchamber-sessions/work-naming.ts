import { z } from 'zod';
import { binding } from '../../native.js';
import { readLead } from '../session-lead/metadata.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/work-naming.js';

type Options = Parameters<typeof API.createWorkNamer>[0];
type Session = NonNullable<Awaited<ReturnType<Options['getSession']>>>;
type Rename = Awaited<ReturnType<NonNullable<Options['renamePlaceholderBranch']>>>;
const text = z.string().trim().catch('');
const metadata = z.object({ openchamber: z.record(z.string(), z.json()) });
const workTitle = z.object({ title: z.string().trim().min(1), by: z.string().optional() });
const userTitle = (session: Session) => workTitle.safeParse(metadata.safeParse(session.metadata).data?.openchamber.workTitle).data?.by === 'user';
const normalize = (value: string) => text.parse(value).replace(/\\/g, '/').replace(/\/+$/, '');
const linked = binding<(directory: string, rows: { path: string }[], clean: typeof normalize) => string | null>('core.linkedCheckout');
const rename = binding<(error: Options['createError'], placeholder: string | null, branch: string) => boolean>('core.branchName');
const result = binding<(task: 'worktree' | 'lead' | 'session', session: Session, title: string, named: boolean,
  branch: string, renamed: Rename) => Awaited<ReturnType<ReturnType<typeof API.createWorkNamer>['name']>>>('core.taskName');
export const linkedWorktreeOf: typeof API.linkedWorktreeOf = (directory, rows) => linked(directory, rows, normalize);
export const createWorkNamer: typeof API.createWorkNamer = options => {
  const { getSession, renameSession, listWorktrees, setWorktreeTaskTitle, createError } = options;
  async function find(directory: string) {
    try { return linkedWorktreeOf(directory, await listWorktrees(directory)); }
    catch { return null; }
  }
  return {
    async carryToWorktree({ sessionId, worktree }) {
      const session = await getSession(sessionId);
      const title = text.parse(session?.title);
      if (!session || !title) return null;
      return setWorktreeTaskTitle(worktree, { title, by: userTitle(session) ? 'user' : 'agent', session: sessionId });
    },
    async name({ sessionId, title: raw, branch: requested }) {
      if (!sessionId) throw createError('sessionId is required when the call does not come from a session', 400);
      const title = text.parse(raw).split(/\r?\n/, 1)[0]?.trim().slice(0, 120);
      if (!title) throw createError('title is required', 400);
      const session = await getSession(sessionId);
      if (!session) throw createError(`Session not found: ${sessionId}`, 404);
      const directory = text.parse(session.location?.directory) || text.parse(session.directory);
      if (readLead(session.metadata, session.parentID) && renameSession) {
        const named = !userTitle(session);
        if (named && text.parse(session.title) !== title) await renameSession(session.id, title);
        return result('lead', session, title, named, '', null);
      }
      const space = await options.nameSpaceTask?.(directory, title);
      if (space) return space;
      const worktree = directory && await find(directory);
      const branch = text.parse(requested);
      if (!worktree) return result('session', session, title, false, branch, null);
      const placeholder = await options.readPlaceholderBranch?.(worktree).catch(() => null) ?? null;
      let renamed: Rename = null;
      if (rename(createError, placeholder, branch)) {
        try { renamed = await options.renamePlaceholderBranch?.(worktree, branch) ?? null; }
        catch (error) {
          throw createError(error instanceof Error ? error.message : String(error), Number(controlErrorFields(error)?.status) || 500);
        }
      }
      const saved = await setWorktreeTaskTitle(worktree, { title, by: 'agent' });
      return result('worktree', session, saved.title, saved.applied, branch, renamed);
    },
  };
};
