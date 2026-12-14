import { z } from 'zod';

import type {
  DirectoryListResult,
  FileContentSearchOutcome,
  FileContentSearchQuery,
  FileDownloadResult,
  FileDownloadTransfer,
  FileReadOptions,
  FileSearchQuery,
  FileSearchResult,
  FilesAPI,
  TextFileReadResult,
} from '@openchamber/ui/lib/api/types';
import { opencodeClient } from '@openchamber/ui/lib/opencode/client';
import {
  FilesystemError,
  parseFilesystemErrorReason,
  type FilesystemErrorReason,
} from '@openchamber/ui/lib/api/files-errors';
import { parseFileTextEncoding, type FileManager } from '@openchamber/ui/lib/api/files-api';
import { runtimeFetch, type RuntimeFetchOptions } from '@openchamber/ui/lib/runtime-fetch';
import { getRuntimeUrlResolver, type RuntimeUrlResolver } from '@openchamber/ui/lib/runtime-url';
import { directoryKeyOn, isSameUpstream, locationOf, remoteDirectoryHeaders } from '@openchamber/ui/lib/locations/location';
import { spaceRootDirectory } from '@openchamber/ui/lib/spaces/space-route';
import { localProjectRootOf } from '@openchamber/ui/lib/locations/localProjectRoots';

const normalizePath = (path: string): string => path.replace(/\\/g, '/');

const keyedOn = (reference: string | undefined, machinePath: string): string => normalizePath(directoryKeyOn(locationOf(reference), normalizePath(machinePath)));

type SearchFiles = typeof opencodeClient.searchFiles;

export type SaveFileDownload = (
  filename: string,
  read: (signal: AbortSignal) => Promise<Response>,
  transfer?: FileDownloadTransfer,
) => Promise<FileDownloadResult>;

export interface DownloadFileDeps {
  resolveDirectory: (override?: string, path?: string) => string | undefined;
  directoryHeaders: (override?: string, path?: string) => Record<string, string> | undefined;
  statFile: NonNullable<FilesAPI['statFile']>;
  resolver: () => RuntimeUrlResolver;
}

type DownloadRuntimeFile = (
  target: string,
  options: FileReadOptions | undefined,
  transfer: FileDownloadTransfer | undefined,
  deps: DownloadFileDeps,
) => Promise<FileDownloadResult | void>;

export const prepareFileDownload = (target: string, options: FileReadOptions | undefined, directoryHeaders: DownloadFileDeps['directoryHeaders']) => {
  const params = new URLSearchParams({ path: target, download: 'true' });
  if (options?.allowOutsideWorkspace) {
    params.set('allowOutsideWorkspace', 'true');
  }
  if (options?.outsideFileGrant) {
    params.set('outsideFileGrant', options.outsideFileGrant);
  }
  const filename = target.split('/').pop() || 'file';
  const headers = directoryHeaders(options?.directory, target);
  const read = (signal?: AbortSignal) => {
    const request: RuntimeFetchOptions = { query: params, headers };
    if (signal) request.signal = signal;
    return runtimeFetch('/api/fs/raw', request);
  };
  return { filename, read };
};

interface RuntimeFilesAPIOptions {
  urls?: RuntimeUrlResolver;
  getDirectory?: () => string | undefined;
  saveFileDownload?: SaveFileDownload;
  downloadRuntimeFile?: DownloadRuntimeFile;

  searchFiles?: SearchFiles;
}

const defaultSearchFiles: SearchFiles = (query, options) => opencodeClient.searchFiles(query, options);

type WebDirectoryEntry = {
  name?: string;
  path?: string;
  isDirectory?: boolean;
  isFile?: boolean;
  isSymbolicLink?: boolean;
};

type WebDirectoryListResponse = {
  directory?: string;
  path?: string;
  entries?: WebDirectoryEntry[];
};

type WebFileMutationResponse = {
  success?: boolean;
  path?: string;
  error?: string;
  reason?: FilesystemErrorReason;
  maxBytes?: number;
  character?: unknown;
  encoding?: unknown;
};

const toDirectoryListResult = (fallbackDirectory: string, payload: WebDirectoryListResponse): DirectoryListResult => {
  if (!payload || !Array.isArray(payload.entries)) {
    throw new FilesystemError('Directory listing returned an invalid response', {
      reason: 'invalid-response',
    });
  }
  const answered = payload?.directory || payload?.path;
  const directory = answered ? keyedOn(fallbackDirectory, answered) : normalizePath(fallbackDirectory);

  return {
    directory,
    entries: payload.entries
      .filter((entry): entry is Required<Pick<WebDirectoryEntry, 'name' | 'path'>> & { isDirectory?: boolean } =>
        Boolean(entry && typeof entry.name === 'string' && typeof entry.path === 'string')
      )
      .map((entry) => ({
        name: entry.name,
        path: keyedOn(fallbackDirectory, entry.path),
        isDirectory: Boolean(entry.isDirectory),
      })),
  };
};


const upstreamRootOf = (path: string | undefined): string | null => {
  const location = locationOf(path);
  if (location.kind === 'space') return spaceRootDirectory(location.spaceId);
  if (location.kind === 'node') return directoryKeyOn(location, '/');
  return null;
};

const createDirectoryContext = (getDirectory?: () => string | undefined) => {
  let lastLocalDirectory: string | undefined;
  const resolveDirectory = (override?: string, path?: string): string | undefined => {
    const current = getDirectory?.();
    if (current && upstreamRootOf(current) === null) lastLocalDirectory = current;
    const crossing = Boolean(path) && !isSameUpstream(current, path);
    const pathRoot = upstreamRootOf(path);
    return override
      || (crossing && path ? pathRoot ?? localProjectRootOf(path) ?? lastLocalDirectory : current);
  };
  const directoryHeaders = (override?: string, path?: string): Record<string, string> | undefined => {
    const directory = resolveDirectory(override, path);
    if (!directory) return undefined;
    return (locationOf(directory).kind === 'node' ? remoteDirectoryHeaders(directory) : null) ?? { 'x-opencode-directory': directory };
  };
  return { resolveDirectory, directoryHeaders };
};

const contentSearchResponseSchema = z.object({
  matches: z.array(z.object({
    path: z.string(),
    relativePath: z.string(),
    line: z.number().int().positive(),
    column: z.number().int().positive(),
    text: z.string(),
    ranges: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])),
    cutStart: z.boolean(),
  })),
  stopped: z.enum(['limit', 'deadline']).nullable(),
});

const contentSearchErrorSchema = z.object({
  error: z.string().optional(),
  reason: z.string().optional(),
});

const fileSearchResponseSchema = z.object({
  files: z.array(z.object({ path: z.string(), relativePath: z.string() })),
});

export const createRuntimeFilesAPI = ({ urls, getDirectory, searchFiles = defaultSearchFiles, saveFileDownload, downloadRuntimeFile }: RuntimeFilesAPIOptions): FilesAPI => {
  const { resolveDirectory, directoryHeaders } = createDirectoryContext(getDirectory);
  const resolver = (): RuntimeUrlResolver => urls ?? getRuntimeUrlResolver();

  const statFileImpl: NonNullable<FilesAPI['statFile']> = async (path: string, options?: FileReadOptions) => {
    const target = normalizePath(path);
    const params = new URLSearchParams({ path: target });
    if (options?.allowOutsideWorkspace) {
      params.set('allowOutsideWorkspace', 'true');
    }
    if (options?.outsideFileGrant) {
      params.set('outsideFileGrant', options.outsideFileGrant);
    }
    const response = await runtimeFetch('/api/fs/stat', {
      query: params,
      signal: AbortSignal.timeout(30_000),
      headers: directoryHeaders(options?.directory, target),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: response.statusText })) as {
        error?: string;
        reason?: unknown;
      };
      throw new FilesystemError(error.error || 'Failed to stat file', {
        reason: parseFilesystemErrorReason(error.reason),
        status: response.status,
      });
    }

    const result = await response.json().catch(() => ({}));
    return {
      path: typeof (result as { path?: string }).path === 'string' ? keyedOn(target, (result as { path: string }).path) : target,
      isFile: Boolean((result as { isFile?: boolean }).isFile),
      size: typeof (result as { size?: number }).size === 'number' ? (result as { size: number }).size : 0,
      mtimeMs: typeof (result as { mtimeMs?: number }).mtimeMs === 'number' ? (result as { mtimeMs: number }).mtimeMs : undefined,
    };
  };

  return {
    async listDirectory(path: string, options): Promise<DirectoryListResult> {
      const target = normalizePath(path);
      const params = new URLSearchParams();
      if (target) {
        params.set('path', target);
      }
      if (options?.respectGitignore) {
        params.set('respectGitignore', 'true');
      }

      const response = await runtimeFetch('/api/fs/list', {
        query: params,
        headers: directoryHeaders(undefined, target),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: response.statusText })) as {
          error?: string;
          reason?: unknown;
        };
        throw new FilesystemError(
          error.error || 'Failed to list directory',
          {
            reason: parseFilesystemErrorReason(error.reason),
            status: response.status,
          },
        );
      }

      const result = (await response.json()) as WebDirectoryListResponse;
      return toDirectoryListResult(target, result);
    },

    async search(payload: FileSearchQuery): Promise<FileSearchResult[]> {
      const directory = normalizePath(payload.directory);
      const includeHidden = Boolean(payload.includeHidden);
      const respectGitignore = payload.respectGitignore !== false;

      if (includeHidden || !respectGitignore) {
        const params = new URLSearchParams();
        params.set('query', payload.query);
        if (directory) params.set('directory', directory);
        if (typeof payload.maxResults === 'number' && Number.isFinite(payload.maxResults)) {
          params.set('limit', String(payload.maxResults));
        }
        if (includeHidden) params.set('includeHidden', 'true');
        if (!respectGitignore) params.set('respectGitignore', 'false');

        const response = await runtimeFetch('/api/fs/search', {
          query: params,
          signal: payload.signal,
          headers: directoryHeaders(directory),
        });
        if (!response.ok) {
          const error = await response.json().catch(() => ({ error: response.statusText })) as { error?: string };
          throw new Error(error.error || 'Failed to search files');
        }
        const result = fileSearchResponseSchema.safeParse(await response.json().catch(() => null));
        if (!result.success) {
          throw new FilesystemError('File search returned an invalid response', { reason: 'invalid-response' });
        }
        return result.data.files.map((file) => ({
          path: keyedOn(directory, file.path),
          preview: [normalizePath(file.relativePath)],
        }));
      }



      const hits = await searchFiles(payload.query, {
        directory,
        limit: typeof payload.maxResults === 'number' && Number.isFinite(payload.maxResults)
          ? payload.maxResults
          : undefined,
        type: 'file',
      });

      return hits.map((hit) => ({
        path: normalizePath(hit.path),
        preview: [normalizePath(hit.relativePath)],
      }));
    },

    async searchContents(payload: FileContentSearchQuery): Promise<FileContentSearchOutcome> {
      const directory = normalizePath(payload.directory);
      const params = new URLSearchParams({ query: payload.query, regex: payload.regex ? 'true' : 'false' });
      if (payload.limit !== undefined) {
        params.set('limit', String(payload.limit));
      }
      if (payload.includeHidden) {
        params.set('includeHidden', 'true');
      }
      if (payload.respectGitignore === false) {
        params.set('respectGitignore', 'false');
      }

      const response = await runtimeFetch('/api/fs/find-in-files', {
        query: params,
        cache: 'no-store',
        signal: payload.signal,
        headers: directoryHeaders(directory),
      });

      if (response.ok) {
        const parsed = contentSearchResponseSchema.safeParse(await response.json().catch(() => null));
        if (!parsed.success) {
          throw new FilesystemError('Content search returned an invalid response', { reason: 'invalid-response' });
        }
        return {
          status: 'ok',
          matches: parsed.data.matches.map((match) => ({ ...match, path: keyedOn(directory, match.path) })),
          stopped: parsed.data.stopped,
        };
      }

      const failure = contentSearchErrorSchema.safeParse(await response.json().catch(() => null));
      const reason = failure.success ? failure.data.reason : undefined;
      if (response.status === 501 && reason === 'search-unavailable') {
        return { status: 'unavailable' };
      }
      if (response.status === 400 && reason === 'invalid-pattern') {
        return { status: 'invalid-pattern', message: failure.success && failure.data.error ? failure.data.error : 'Invalid regular expression' };
      }
      throw new FilesystemError(
        (failure.success && failure.data.error) || response.statusText || 'Failed to search file contents',
        { status: response.status },
      );
    },

    async createDirectory(path: string): Promise<{ success: boolean; path: string }> {
      const target = normalizePath(path);
      const response = await runtimeFetch('/api/fs/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...directoryHeaders(undefined, target) },
        body: JSON.stringify({ path: target }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: response.statusText }));
        throw new Error((error as { error?: string }).error || 'Failed to create directory');
      }

      const result = await response.json();
      return {
        success: Boolean(result?.success),
        path: typeof result?.path === 'string' ? keyedOn(target, result.path) : target,
      };
    },

    statFile: statFileImpl,

    async readFile(path: string, options): Promise<TextFileReadResult> {
      const target = normalizePath(path);
      const params = new URLSearchParams({ path: target });
      if (options?.allowOutsideWorkspace) {
        params.set('allowOutsideWorkspace', 'true');
      }
      if (options?.outsideFileGrant) {
        params.set('outsideFileGrant', options.outsideFileGrant);
      }
      if (options?.optional) {
        params.set('optional', 'true');
      }
      const response = await runtimeFetch('/api/fs/read', {
        query: params,
        signal: AbortSignal.timeout(30_000),
        cache: options?.optional || options?.fresh ? 'no-store' : 'default',
        headers: directoryHeaders(options?.directory, target),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: response.statusText }));
        throw new Error((error as { error?: string }).error || 'Failed to read file');
      }

      const content = await response.text();
      return { content, path: target, encoding: parseFileTextEncoding(response.headers.get('x-file-encoding')) };
    },

    async writeFile(path: string, content: string, options): Promise<{ success: boolean; path: string }> {
      const target = normalizePath(path);
      const response = await runtimeFetch('/api/fs/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...directoryHeaders(undefined, target) },
        body: JSON.stringify({ path: target, content, encoding: options?.encoding }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: response.statusText })) as WebFileMutationResponse;
        throw new FilesystemError(error.error || 'Failed to write file', {
          reason: parseFilesystemErrorReason(error.reason),
          status: response.status,
          character: typeof error.character === 'string' ? error.character : undefined,
          encoding: typeof error.encoding === 'string' ? parseFileTextEncoding(error.encoding) : undefined,
        });
      }

      const result = await response.json().catch(() => ({}));
      return {
        success: Boolean((result as { success?: boolean }).success),
        path: typeof (result as { path?: string }).path === 'string' ? keyedOn(target, (result as { path: string }).path) : target,
      };
    },

    async createFile(path: string): Promise<{ success: boolean; path: string }> {
      const target = normalizePath(path);
      const response = await runtimeFetch('/api/fs/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...directoryHeaders(undefined, target) },
        body: JSON.stringify({ path: target }),
      });

      if (response.status === 404 || response.status === 405) {
        throw new FilesystemError('This server cannot create files safely', { reason: 'unsupported', status: response.status });
      }
      const result: WebFileMutationResponse | null = await response.json().catch(() => null);
      if (!response.ok) {
        throw new FilesystemError(result?.error || 'Failed to create file', {
          reason: parseFilesystemErrorReason(result?.reason),
          status: response.status,
        });
      }
      if (result?.success !== true) {
        throw new FilesystemError('This server cannot create files safely', { reason: 'unsupported', status: response.status });
      }
      return { success: true, path: result.path ? keyedOn(target, result.path) : target };
    },

    async uploadFile(path: string, file: Blob, options): Promise<{ success: boolean; path: string }> {
      const target = normalizePath(path);
      const response = await runtimeFetch('/api/fs/upload', {
        method: 'POST',
        query: {
          path: target,
          overwrite: options?.overwrite ? 'true' : undefined,
        },
        headers: {
          'Content-Type': 'application/octet-stream',
          ...directoryHeaders(options?.directory, target),
        },
        body: file,
      });

      if (!response.ok) {
        const error: WebFileMutationResponse = await response.json().catch(() => ({ error: response.statusText }));
        throw new FilesystemError(error.error || 'Failed to upload file', {
          reason: parseFilesystemErrorReason(error.reason),
          status: response.status,
          maxBytes: error.maxBytes,
        });
      }

      const result: WebFileMutationResponse = await response.json().catch(() => ({}));
      return {
        success: Boolean(result.success),
        path: result.path ? keyedOn(target, result.path) : target,
      };
    },

    async delete(path: string): Promise<{ success: boolean }> {
      const target = normalizePath(path);
      const response = await runtimeFetch('/api/fs/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...directoryHeaders(undefined, target) },
        body: JSON.stringify({ path: target }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: response.statusText }));
        throw new Error((error as { error?: string }).error || 'Failed to delete file');
      }

      const result = await response.json().catch(() => ({}));
      return { success: Boolean((result as { success?: boolean }).success) };
    },

    async rename(oldPath: string, newPath: string): Promise<{ success: boolean; path: string }> {
      const response = await runtimeFetch('/api/fs/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...directoryHeaders(undefined, oldPath) },
        body: JSON.stringify({ oldPath, newPath }),
      });

      if (!response.ok) {
        const error: WebFileMutationResponse = await response.json().catch(() => ({ error: response.statusText }));
        throw new FilesystemError(error.error || 'Failed to rename file', {
          reason: parseFilesystemErrorReason(error.reason),
          status: response.status,
        });
      }

      const result: WebFileMutationResponse = await response.json().catch(() => ({}));
      return {
        success: Boolean(result.success),
        path: result.path ? keyedOn(newPath, result.path) : newPath,
      };
    },

    async getFileManager(signal): Promise<FileManager | null> {
      const response = await runtimeFetch('/api/fs/reveal', { signal });
      if (response.status === 404 || response.status === 405) return null;
      if (!response.ok) throw new Error('Could not read the server file manager');
      const answer: unknown = await response.json();
      return z.object({ fileManager: z.enum(['finder', 'explorer', 'other']).nullable() }).parse(answer).fileManager;
    },

    async revealPath(targetPath: string): Promise<{ success: boolean }> {
      const response = await runtimeFetch('/api/fs/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...directoryHeaders(undefined, targetPath) },
        body: JSON.stringify({ path: normalizePath(targetPath) }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: response.statusText }));
        throw new Error((error as { error?: string }).error || 'Failed to reveal path');
      }

      const result = await response.json().catch(() => ({}));
      return { success: Boolean((result as { success?: boolean }).success) };
    },

    downloadFile: saveFileDownload
      ? async (path, options, transfer) => {
        const { filename, read } = prepareFileDownload(normalizePath(path), options, directoryHeaders);
        return saveFileDownload(filename, read, transfer);
      }
      : downloadRuntimeFile && (async (path, options, transfer) => downloadRuntimeFile(normalizePath(path), options, transfer, {
        resolveDirectory,
        directoryHeaders,
        statFile: statFileImpl,
        resolver,
      })),
  };
};
