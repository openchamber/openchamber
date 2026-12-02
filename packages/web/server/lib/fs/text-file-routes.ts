import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';

import { containedPath, containedWritePath } from './workspace-target.js';
import { createKeyedSerializer, createTextFileWriter, DanglingLinkError, FileExistsError } from './text-write.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type { Application, Request, Response } from '../shared/http-contracts.js';

type WorkspaceTarget = { ok: true; base: string; resolved: string } | { ok: false; error: string };

type TextFileRouteDependencies = {
  fsPromises: typeof nodeFsPromises;
  path: typeof nodePath;
  os: { homedir: () => string };
  resolveWorkspaceTarget: (req: Request, targetPath: string) => Promise<WorkspaceTarget>;
  isOsPermissionError: (error: unknown) => error is { code: 'EACCES' | 'EPERM' };
  sendOsPermissionDenied: (res: Response, message: string) => Response;
};

const bodyField = ({ body }: Request, name: 'path' | 'content') => (isRecord(body) && isString(body[name]) ? body[name] : undefined);

export const registerTextFileRoutes = (app: Application, {
  fsPromises,
  path,
  os,
  resolveWorkspaceTarget,
  isOsPermissionError,
  sendOsPermissionDenied,
}: TextFileRouteDependencies) => {
  const textFiles = createTextFileWriter(fsPromises);
  const inArrivalOrder = createKeyedSerializer();

  const writeContained = async (
    req: Request,
    res: Response,
    filePath: string,
    contain: typeof containedWritePath,
    write: (targetPath: string) => Promise<void>,
  ) => {
    const resolved = await resolveWorkspaceTarget(req, filePath);
    if (!resolved.ok) {
      return res.status(400).json({ error: resolved.error });
    }

    const targetPath = await contain(resolved, { fsPromises, path, os });
    if (!targetPath) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await fsPromises.mkdir(path.dirname(targetPath), { recursive: true });
    await write(targetPath);
    return res.json({ success: true, path: resolved.resolved });
  };

  app.post('/api/fs/write', async (req, res) => {
    const filePath = bodyField(req, 'path');
    const content = bodyField(req, 'content');
    if (!filePath) {
      return res.status(400).json({ error: 'Path is required' });
    }
    if (content === undefined) {
      return res.status(400).json({ error: 'Content is required' });
    }

    return inArrivalOrder(filePath, async () => {
      try {
        return await writeContained(req, res, filePath, containedWritePath, (writePath) => textFiles.write(writePath, content));
      } catch (error) {
        if (error instanceof DanglingLinkError) {
          return res.status(403).json({ error: 'Access denied' });
        }
        if (isOsPermissionError(error)) {
          return sendOsPermissionDenied(res, 'Access denied');
        }
        console.error('Failed to write file:', error);
        return res.status(500).json({ error: (error instanceof Error && error.message) || 'Failed to write file' });
      }
    });
  });

  app.post('/api/fs/create', async (req, res) => {
    const filePath = bodyField(req, 'path');
    if (!filePath) {
      return res.status(400).json({ error: 'Path is required' });
    }

    return inArrivalOrder(filePath, async () => {
      try {
        return await writeContained(req, res, filePath, containedPath, (createPath) => textFiles.create(createPath));
      } catch (error) {
        if (error instanceof FileExistsError) {
          return res.status(409).json({ error: 'File already exists', reason: 'already-exists' });
        }
        if (isOsPermissionError(error)) {
          return sendOsPermissionDenied(res, 'Access denied');
        }
        console.error('Failed to create file:', error);
        return res.status(500).json({ error: (error instanceof Error && error.message) || 'Failed to create file' });
      }
    });
  });
};
