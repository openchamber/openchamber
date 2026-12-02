import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatMcpCwdResolver, resolveManagedChatsRoot } from './mcp-pool-cwd.mjs';

test('resolves managed chats root from explicit env, data dir, or home', () => {
  assert.equal(
    resolveManagedChatsRoot({ env: { OPENCHAMBER_CHATS_DIR: '/custom/chats' }, homeDir: '/home/u', platform: 'linux' }),
    '/custom/chats',
  );
  assert.equal(
    resolveManagedChatsRoot({ env: { OPENCHAMBER_DATA_DIR: '/data/oc' }, homeDir: '/home/u', platform: 'linux' }),
    '/data/oc/chats',
  );
  assert.equal(
    resolveManagedChatsRoot({ env: {}, homeDir: '/home/u', platform: 'linux' }),
    '/home/u/.config/openchamber/chats',
  );
});

test('maps per-session chat directories to the shared chats root and leaves projects untouched', () => {
  const resolve = createChatMcpCwdResolver({
    env: {},
    homeDir: 'C:\\Users\\Vikto',
    platform: 'win32',
    realpath: (p) => p,
  });

  assert.equal(
    resolve('C:\\Users\\Vikto\\.config\\openchamber\\chats\\2026-11-27\\session-18cf6d9c'),
    'C:\\Users\\Vikto\\.config\\openchamber\\chats',
  );
  assert.equal(
    resolve('c:\\users\\vikto\\.config\\openchamber\\chats\\2026-11-02\\session-18ba49c0'),
    'C:\\Users\\Vikto\\.config\\openchamber\\chats',
  );
  assert.equal(
    resolve('C:\\Users\\Vikto\\.config\\openchamber\\chats-other\\session-1'),
    'C:\\Users\\Vikto\\.config\\openchamber\\chats-other\\session-1',
  );
  assert.equal(
    resolve('C:\\Users\\Vikto\\Desktop\\Seven Hills Alpha'),
    'C:\\Users\\Vikto\\Desktop\\Seven Hills Alpha',
  );
});

test('matches canonical symlinked chat directories to the configured root', () => {
  const resolve = createChatMcpCwdResolver({
    env: { OPENCHAMBER_CHATS_DIR: '/Users/me/.config/openchamber/chats' },
    homeDir: '/Users/me',
    platform: 'darwin',
    realpath: () => '/Volumes/Data/chats',
  });

  assert.equal(
    resolve('/Volumes/Data/chats/2026-11-27/session-abc'),
    '/Users/me/.config/openchamber/chats',
  );
  assert.equal(
    resolve('/Volumes/Data/Chats/my-project'),
    '/Volumes/Data/Chats/my-project',
  );
});
