import { describe, expect, it, mock, spyOn } from 'bun:test';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

mock.module('vscode', () => ({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: '/workspace' } }],
    fs: { createDirectory: ({ fsPath }) => fs.mkdir(fsPath, { recursive: true }) },
  },
  Uri: {
    file: (fsPath) => ({ fsPath }),
  },
  FileType: {
    Directory: 2,
  },
  window: {},
}));

const { handleFsBridgeMessage } = await import('./bridge-fs-runtime');

const deps = {
  getOpenCodeConnection: () => ({ mode: 'managed', status: 'connected', serverUrl: 'http://127.0.0.1:4096' }),
  resolveUserPath: (value) => value,
  listDirectoryEntries: mock(),
  normalizeFsPath: (value) => value,
  execGit: mock(),
  searchDirectory: mock(),
  resolveFileReadPath: mock(),
  parseDroppedFileReference: mock(),
  readUriAsAttachment: mock(),
};

describe('managed Chats home', () => {
  it('returns an existing Chats root and its filesystem identity', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-chats-'));
    const homedir = spyOn(os, 'homedir').mockReturnValue(home);
    try {
      const root = path.join(home, '.config', 'openchamber', 'chats');
      await fs.mkdir(root, { recursive: true });
      const result = await handleFsBridgeMessage({ id: 'home', type: 'api:fs/home' }, deps);
      expect(result).toMatchObject({ success: true, data: { home, chatsRoot: root, canonicalChatsRoot: await fs.realpath(root) } });
      expect((await fs.stat(root)).isDirectory()).toBe(true);
      expect(await handleFsBridgeMessage({ id: 'home', type: 'api:fs/home' }, deps)).toEqual(result);
    } finally {
      homedir.mockRestore();
      await fs.rm(home, { recursive: true, force: true });
    }
  });

  it('reads home without creating a missing Chats root', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-chats-'));
    const homedir = spyOn(os, 'homedir').mockReturnValue(home);
    try {
      const root = path.join(home, '.config', 'openchamber', 'chats');
      expect(await handleFsBridgeMessage({ id: 'home', type: 'api:fs/home' }, deps))
        .toMatchObject({ success: true, data: { home, chatsRoot: root } });
      await expect(fs.stat(root)).rejects.toThrow();
      expect(await handleFsBridgeMessage({ id: 'mkdir', type: 'api:fs:mkdir', payload: { path: path.join(root, 'day', 'session-a') } }, deps))
        .toMatchObject({ success: true });
      expect((await fs.stat(path.join(root, 'day', 'session-a'))).isDirectory()).toBe(true);
    } finally {
      homedir.mockRestore();
      await fs.rm(home, { recursive: true, force: true });
    }
  });

  it('keeps home readable when only Chat allocation is blocked', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-chats-'));
    const homedir = spyOn(os, 'homedir').mockReturnValue(home);
    try {
      await fs.writeFile(path.join(home, '.config'), 'not a directory');
      const root = path.join(home, '.config', 'openchamber', 'chats');
      expect(await handleFsBridgeMessage({ id: 'home', type: 'api:fs/home' }, deps))
        .toMatchObject({ success: true, data: { home, chatsRoot: root } });
      await expect(handleFsBridgeMessage({ id: 'mkdir', type: 'api:fs:mkdir', payload: { path: path.join(root, 'day', 'session-a') } }, deps)).rejects.toThrow();
    } finally {
      homedir.mockRestore();
      await fs.rm(home, { recursive: true, force: true });
    }
  });
});

describe('revert restore preflight', () => {
  it('checks the managed workspace and refuses configured loopback endpoints', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-revert-'));
    try {
      await fs.mkdir(path.join(directory, '.git'));
      await fs.mkdir(path.join(directory, 'exports'));
      await fs.writeFile(path.join(directory, 'exports', 'report.csv'), 'keep');
      const request = { id: 'check', type: 'api:fs:reverted-folders:check-restore', payload: { directory, files: ['exports'] } };

      expect(await handleFsBridgeMessage(request, deps)).toMatchObject({ success: true, data: { collision: 'exports' } });
      const forwarded = { ...deps.getOpenCodeConnection(), mode: 'external' };
      expect(await handleFsBridgeMessage(request, { ...deps, getOpenCodeConnection: () => forwarded }))
        .toMatchObject({ success: false, error: 'Cannot verify that OpenCode shares this filesystem' });
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});
