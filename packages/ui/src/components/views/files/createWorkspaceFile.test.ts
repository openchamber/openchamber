import { expect, test } from 'bun:test';

import { FilesystemError } from '@/lib/api/files-errors';
import type { FilesAPI } from '@/lib/api/types';

import { createWorkspaceFile } from './createWorkspaceFile';

const filesOn = (disk: Map<string, string>, createFile?: FilesAPI['createFile']): FilesAPI => ({
  listDirectory: async () => ({ directory: '/repo', entries: [] }),
  search: async () => [],
  createDirectory: async (path) => ({ success: true, path }),
  writeFile: async (path, content) => {
    disk.set(path, content);
    return { success: true, path };
  },
  createFile,
});

test('creates a file under a free name and keeps an existing file with that name', async () => {
  const disk = new Map([['/repo/.env', 'TOKEN=keep\n']]);
  const files = filesOn(disk, async (path) => {
    if (disk.has(path)) throw new FilesystemError('File already exists', { reason: 'already-exists', status: 409 });
    disk.set(path, '');
    return { success: true, path };
  });

  expect(await createWorkspaceFile(files, '/repo/.env')).toBe('conflict');
  expect(await createWorkspaceFile(files, '/repo/src/new.ts')).toBe('created');
  expect(Object.fromEntries(disk)).toEqual({ '/repo/.env': 'TOKEN=keep\n', '/repo/src/new.ts': '' });
});

test('never falls back to a save where create-only is unavailable', async () => {
  const disk = new Map([['/repo/.env', 'TOKEN=keep\n']]);
  const olderServer = filesOn(disk, async () => {
    throw new FilesystemError('This server cannot create files safely', { reason: 'unsupported', status: 404 });
  });

  expect(await createWorkspaceFile(olderServer, '/repo/.env')).toBe('unsupported');
  expect(await createWorkspaceFile(filesOn(disk), '/repo/.env')).toBe('unsupported');
  expect(Object.fromEntries(disk)).toEqual({ '/repo/.env': 'TOKEN=keep\n' });
});
