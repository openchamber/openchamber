import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { inspectLocalImage } from './inspect-image.js';

const inspectWithFailure = (error) => inspectLocalImage({
  source: 'image.png',
  directory: path.resolve('workspace'),
  fsPromises: {
    realpath: vi.fn().mockRejectedValue(error),
    open: vi.fn(),
  },
  path,
});

describe('local image inspection failures', () => {
  it.each([
    ['ENOENT', 'missing'],
    ['EACCES', 'error'],
    ['EPERM', 'error'],
    ['ELOOP', 'error'],
  ])('returns %s as %s', async (code, status) => {
    const error = Object.assign(new Error('File unavailable'), { code });
    await expect(inspectWithFailure(error)).resolves.toEqual({ status });
  });

  it.each([
    new Error('Unexpected failure'),
    Object.assign(new Error('I/O failure'), { code: 'EIO' }),
    null,
    undefined,
    'failure',
    42,
  ])('propagates an unrecognized failure unchanged: %s', async (error) => {
    await expect(inspectWithFailure(error)).rejects.toBe(error);
  });
});

describe('local image location', () => {
  it('counts a name that starts with two dots as inside the workspace, and a parent as outside', async () => {
    const directory = path.resolve('workspace');
    const inspect = (source) => inspectLocalImage({
      source,
      directory,
      fsPromises: {
        realpath: async (target) => target,
        open: async () => ({ stat: async () => ({ isFile: () => true, size: 8 }), read: async (buffer) => {
          const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
          bytes.copy(buffer);
          return { bytesRead: bytes.length, buffer };
        }, close: async () => undefined }),
      },
      path,
    });
    expect(await inspect('..shots/a.png')).toMatchObject({ status: 'ready', outsideWorkspace: false });
    expect(await inspect('../a.png')).toMatchObject({ status: 'ready', outsideWorkspace: true });
  });
});
