import * as fs from 'fs';
import * as path from 'path';
import { parseFileNameQuery } from '../../host-shared/lib/fs/relative-path-query.js';
import { createWorkspaceFileNameIndex } from '../../host-shared/lib/fs/workspace-file-names.js';
import { getFsMimeType, normalizeFsPath, resolveFileReadPath, type FsReadPathResolution } from './bridge-fs-helpers-runtime';
import { spawnGit } from './bridge-git-process-runtime';
import { getGitApi } from './gitService';

type ApiProxyResponsePayload = {
  status: number;
  headers: Record<string, string>;
  bodyBase64: string;
};

const MAX_LOCAL_FS_READ_BYTES = 50 * 1024 * 1024;

const workspaceFileNames = createWorkspaceFileNameIndex({ spawn: spawnGit, resolveGitBinary: async () => (await getGitApi())?.git.path || 'git' });

export const base64EncodeUtf8 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

export const collectHeaders = (headers: Headers): Record<string, string> => {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
};

export const buildUnavailableApiResponse = (): ApiProxyResponsePayload => {
  const body = JSON.stringify({ error: 'OpenCode API unavailable' });
  return {
    status: 503,
    headers: { 'content-type': 'application/json' },
    bodyBase64: base64EncodeUtf8(body),
  };
};

export const sanitizeForwardHeaders = (input: Record<string, string> | undefined): Record<string, string> => {
  const headers: Record<string, string> = { ...(input || {}) };
  delete headers['content-length'];
  delete headers['host'];
  delete headers['connection'];
  return headers;
};

const buildProxyJsonError = (status: number, error: string): ApiProxyResponsePayload => ({
  status,
  headers: { 'content-type': 'application/json' },
  bodyBase64: base64EncodeUtf8(JSON.stringify({ error })),
});

const normalizeFsProxyPath = (pathname: string): '/api/fs/stat' | '/api/fs/read' | '/api/fs/raw' | null => {
  if (pathname === '/api/fs/stat' || pathname === '/fs/stat') return '/api/fs/stat';
  if (pathname === '/api/fs/read' || pathname === '/fs/read') return '/api/fs/read';
  if (pathname === '/api/fs/raw' || pathname === '/fs/raw') return '/api/fs/raw';
  return null;
};

const readLocalFileWithinLimit = async (filePath: string): Promise<Buffer | null> => {
  const chunks: Buffer[] = [];
  let bytesRead = 0;
  const stream = fs.createReadStream(filePath, { start: 0, end: MAX_LOCAL_FS_READ_BYTES });

  for await (const chunk of stream) {
    bytesRead += chunk.length;
    if (bytesRead > MAX_LOCAL_FS_READ_BYTES) {
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytesRead);
};

export const tryHandleLocalFsProxy = async (method: string, requestPath: string, requestDirectory: string | null): Promise<ApiProxyResponsePayload | null> => {
  let parsed: URL;
  try {
    parsed = new URL(requestPath, 'https://openchamber.local');
  } catch {
    return buildProxyJsonError(400, 'Invalid request path');
  }

  const readMethod = method === 'GET' || method === 'HEAD';

  if (parsed.pathname === '/api/fs/find-by-name') {
    if (!readMethod) return buildProxyJsonError(405, 'Method not allowed');
    const name = parseFileNameQuery(parsed.searchParams.get('name') ?? '');
    if (!name) return buildProxyJsonError(400, 'A plain file name or a relative path suffix is required');
    const directory = requestDirectory?.trim() ?? '';
    if (!path.isAbsolute(directory)) return buildProxyJsonError(400, 'Active workspace is required');
    const access = await resolveFileReadPath(directory, directory);
    if (!access.ok) return buildProxyJsonError(access.status, access.error);
    const find = parsed.searchParams.get('live') === 'true' ? workspaceFileNames.findLive : workspaceFileNames.find;
    const paths = await find(path.resolve(directory), name);
    if (!paths) return buildProxyJsonError(500, 'Could not list the workspace files');
    return {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      bodyBase64: base64EncodeUtf8(JSON.stringify({ paths })),
    };
  }

  const fsProxyPath = normalizeFsProxyPath(parsed.pathname);
  if (parsed.pathname === '/api/fs/directory-stat' || parsed.pathname === '/api/fs/directory-stats') {
    return buildProxyJsonError(501, 'Directory availability probes are not supported in the VS Code runtime');
  }
  if (/^\/api\/openchamber\/sessions\/[^/]+\/markdown-image-grants$/.test(parsed.pathname)) {
    return buildProxyJsonError(501, 'Markdown image grants are not supported in the VS Code runtime');
  }
  if (!fsProxyPath) {
    return null;
  }

  if (!readMethod) {
    return buildProxyJsonError(405, 'Method not allowed');
  }

  const targetPath = parsed.searchParams.get('path') || '';
  const optional = parsed.searchParams.get('optional') === 'true';
  const resolution: FsReadPathResolution = await resolveFileReadPath(
    targetPath,
    parsed.searchParams.get('directory') || undefined,
  );
  if (!resolution.ok) {
    if (fsProxyPath === '/api/fs/stat' && optional && resolution.status === 404) {
      return {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        },
        bodyBase64: base64EncodeUtf8(JSON.stringify({ path: targetPath, exists: false })),
      };
    }
    return buildProxyJsonError(resolution.status, resolution.error);
  }

  try {
    const stats = await fs.promises.stat(resolution.resolvedPath);
    if (!stats.isFile()) {
      return buildProxyJsonError(400, 'Specified path is not a file');
    }

    if (fsProxyPath === '/api/fs/stat') {
      return {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        },
        bodyBase64: base64EncodeUtf8(JSON.stringify({
          path: normalizeFsPath(resolution.resolvedPath),
          isFile: true,
          size: stats.size,
          mtimeMs: stats.mtimeMs,
        })),
      };
    }

    if (stats.size > MAX_LOCAL_FS_READ_BYTES) {
      return buildProxyJsonError(413, 'File is too large to read');
    }

    const content = await readLocalFileWithinLimit(resolution.resolvedPath);
    if (content === null) {
      return buildProxyJsonError(413, 'File is too large to read');
    }

    if (fsProxyPath === '/api/fs/read') {
      return {
        status: 200,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        },
        bodyBase64: base64EncodeUtf8(content.toString('utf8')),
      };
    }

    return {
      status: 200,
      headers: {
        'content-type': getFsMimeType(resolution.resolvedPath),
        'cache-control': 'no-store',
      },
      bodyBase64: content.toString('base64'),
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err?.code === 'ENOENT') {
      if (fsProxyPath === '/api/fs/stat' && optional) {
        return {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
          },
          bodyBase64: base64EncodeUtf8(JSON.stringify({ path: targetPath, exists: false })),
        };
      }
      return buildProxyJsonError(404, 'File not found');
    }
    if (fsProxyPath === '/api/fs/stat') {
      return buildProxyJsonError(500, 'Unable to stat file');
    }
    return buildProxyJsonError(500, 'Unable to read file');
  }
};
