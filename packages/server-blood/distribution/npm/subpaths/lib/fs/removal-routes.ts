import { mount, problem, field, text } from '../../fs-boundary.js';
import { containedPathOrChatFolder } from './workspace-target.js';
import { checkRevertRestorePaths, removeRevertedFolders, revertRestorePathsSchema, revertedFoldersBodySchema } from './reverted-folders.js';
import type * as contract from '../../../contracts/lib/fs/removal-routes.js';
import { z } from 'zod';

const failure = z.object({ code: z.string().optional(), message: z.string().optional() });
export const registerRemovalRoutes: typeof contract.registerRemovalRoutes = (app, deps) => {
  const { fsPromises, path, chatsRoots, resolveWorkspaceTarget, resolveProjectDirectory, isOsPermissionError,
    sendOsPermissionDenied, openCodeSharesFilesystem, listUntrackedFolders } = deps;
  mount(app, {
    async delete(req, res) {
      const file = text(field(req.body, 'path'));
      if (!file) return problem(res, 400, 'Path is required');
      try {
        const target = await resolveWorkspaceTarget(req, file);
        if (!target.ok) return problem(res, 400, target.error);
        const name = await containedPathOrChatFolder(target, chatsRoots, deps);
        if (!name) return problem(res, 403, 'Access denied');
        await fsPromises.rm(name, { recursive: true, force: true });
        return res.json({ success: true, path: target.resolved });
      } catch (error) {
        const info = failure.safeParse(error).data;
        if (info?.code === 'ENOENT') return problem(res, 404, 'File or directory not found');
        if (isOsPermissionError(error)) return sendOsPermissionDenied(res, 'Access denied');
        console.error('Failed to delete path:', error);
        return problem(res, 500, info?.message || 'Failed to delete path');
      }
    },
    async 'reverted-folders/check-restore'(req, res) {
      const input = revertRestorePathsSchema.safeParse(req.body);
      if (!input.success) return problem(res, 400, 'files are required');
      if (!openCodeSharesFilesystem()) return problem(res, 501, 'Cannot verify that OpenCode shares this filesystem');
      const { directory, error } = await resolveProjectDirectory(req);
      if (!directory) return problem(res, 400, error || 'Directory is required');
      return res.json(await checkRevertRestorePaths(directory, input.data.files, { fsPromises, path }));
    },
    async 'reverted-folders/remove'(req, res) {
      const input = revertedFoldersBodySchema.safeParse(req.body);
      if (!input.success) return problem(res, 400, 'files and turns are required');
      const { directory, error } = await resolveProjectDirectory(req);
      if (!directory) return problem(res, 400, error || 'Directory is required');
      const removed = await removeRevertedFolders({ directory, ...input.data }, { fsPromises, path, listUntrackedFolders });
      return res.json({ removed });
    },
  });
};
