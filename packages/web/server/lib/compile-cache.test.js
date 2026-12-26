import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enableServerCompileCache } from './compile-cache.js';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const cacheHome = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-compile-cache-'));
  roots.push(root);
  return root;
};

const nodeModuleStub = (env, { active } = {}) => ({
  getCompileCacheDir: () => active,
  flushCompileCache: vi.fn(),
  enableCompileCache: vi.fn((directory) => {
    env.NODE_COMPILE_CACHE = directory;
    return { directory: path.join(directory, 'v24-x64') };
  }),
});

describe('enableServerCompileCache', () => {
  it('caches per release, keeps its directory out of child environments and drops older ones', async () => {
    const env = { XDG_CACHE_HOME: await cacheHome() };
    const moduleApi = nodeModuleStub(env);
    const root = path.join(env.XDG_CACHE_HOME, 'openchamber', 'v8-compile-cache', 'server');
    for (const left of ['2.0.0/v24-x64', '2.1.0/v22-x64', '2.1.0/v24-x64']) await fs.mkdir(path.join(root, left), { recursive: true });
    await fs.mkdir(path.join(env.XDG_CACHE_HOME, 'other-app'));

    const cache = enableServerCompileCache({ version: '2.1.0', env, versions: { node: '24.0.0' }, moduleApi });
    expect(moduleApi.enableCompileCache).toHaveBeenCalledWith(path.join(root, '2.1.0'));
    expect(env.NODE_COMPILE_CACHE).toBeUndefined();

    await cache.settle();
    expect(moduleApi.flushCompileCache).toHaveBeenCalledOnce();
    expect(await fs.readdir(root)).toEqual(['2.1.0']);
    expect(await fs.readdir(path.join(root, '2.1.0'))).toEqual(['v24-x64']);
    expect(await fs.readdir(env.XDG_CACHE_HOME)).toContain('other-app');
  });

  it('leaves Bun and a cache that is already on alone', async () => {
    const env = { XDG_CACHE_HOME: await cacheHome() };
    for (const [versions, options] of [[{ bun: '1.5.0' }], [{ node: '24.0.0' }, { active: '/somewhere' }]]) {
      const moduleApi = nodeModuleStub(env, options);
      expect(enableServerCompileCache({ version: '2.1.0', env, versions, moduleApi })).toBeNull();
      expect(moduleApi.enableCompileCache).not.toHaveBeenCalled();
    }
  });
});
