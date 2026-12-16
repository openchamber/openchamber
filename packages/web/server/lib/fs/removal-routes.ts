import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import { z } from 'zod';

import { containedPathOrChatFolder } from './workspace-target.js';
import { checkRevertRestorePaths, removeRevertedFolders, revertRestorePathsSchema, revertedFoldersBodySchema, type UntrackedFolders } from './reverted-folders.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type { Application, Request, Response } from '../shared/http-contracts.js';

type WorkspaceTarget = { ok: true; base: string; resolved: string } | { ok: false; error: string };

export type RemovalRouteDependencies = {
  fsPromises: typeof nodeFsPromises;
  path: typeof nodePath;
  os: { homedir: () => string };
  chatsRoots: string[];
  resolveWorkspaceTarget: (req: Request, targetPath: string) => Promise<WorkspaceTarget>;
  resolveProjectDirectory: (req: Request) => Promise<{ directory: string | null; requestedDirectory?: string | null; error?: string | null }>;
  isOsPermissionError: (error: unknown) => error is { code: 'EACCES' | 'EPERM' };
  sendOsPermissionDenied: (res: Response, message: string) => Response;
  openCodeSharesFilesystem: () => boolean;
  listUntrackedFolders: (directory: string) => Promise<UntrackedFolders>;
};

const fsErrorSchema = z.object({ code: z.string().optional(), message: z.string().optional() });

export const registerRemovalRoutes = (app: Application, {
  fsPromises,
  path,
  os,
  chatsRoots,
  resolveWorkspaceTarget,
  resolveProjectDirectory,
  isOsPermissionError,
  sendOsPermissionDenied,
  openCodeSharesFilesystem,
  listUntrackedFolders,
}: RemovalRouteDependencies) => {
  app.post('/api/fs/delete', async (req, res) => {
    const targetPath = isRecord(req.body) ? req.body.path : undefined;
    if (!targetPath || !isString(targetPath)) {
      return res.status(400).json({ error: 'Path is required' });
    }

    try {
      const resolved = await resolveWorkspaceTarget(req, targetPath);
      if (!resolved.ok) {
        return res.status(400).json({ error: resolved.error });
      }

      const deletePath = await containedPathOrChatFolder(resolved, chatsRoots, { fsPromises, path, os });
      if (!deletePath) {
        return res.status(403).json({ error: 'Access denied' });
      }

      await fsPromises.rm(deletePath, { recursive: true, force: true });
      return res.json({ success: true, path: resolved.resolved });
    } catch (error) {
      const failure = fsErrorSchema.safeParse(error).data;
      if (failure?.code === 'ENOENT') {
        return res.status(404).json({ error: 'File or directory not found' });
      }
      if (isOsPermissionError(error)) {
        return sendOsPermissionDenied(res, 'Access denied');
      }
      console.error('Failed to delete path:', error);
      return res.status(500).json({ error: failure?.message || 'Failed to delete path' });
    }
  });

  app.post('/api/fs/reverted-folders/check-restore', async (req, res) => {
    const input = revertRestorePathsSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: 'files are required' });
    if (!openCodeSharesFilesystem()) return res.status(501).json({ error: 'Cannot verify that OpenCode shares this filesystem' });
    const project = await resolveProjectDirectory(req);
    if (!project.directory) return res.status(400).json({ error: project.error || 'Directory is required' });

    return res.json(await checkRevertRestorePaths(project.directory, input.data.files, { fsPromises, path }));
  });

  app.post('/api/fs/reverted-folders/remove', async (req, res) => {
    const input = revertedFoldersBodySchema.safeParse(req.body);
    if (!input.success) {
      return res.status(400).json({ error: 'files and turns are required' });
    }
    const project = await resolveProjectDirectory(req);
    if (!project.directory) {
      return res.status(400).json({ error: project.error || 'Directory is required' });
    }
    const removed = await removeRevertedFolders({ directory: project.directory, ...input.data }, { fsPromises, path, listUntrackedFolders });
    return res.json({ removed });
  });
};
