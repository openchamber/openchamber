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

describe('local image on a network server', () => {
  const inspect = async (source, directory) => {
    const realpath = vi.fn().mockRejectedValue(Object.assign(new Error('Missing'), { code: 'ENOENT' }));
    const result = await inspectLocalImage({ source, directory, fsPromises: { realpath, open: vi.fn() }, path: path.win32 });
    return { ...result, reads: realpath.mock.calls.length };
  };

  it.each([
    'file:////evil.example/share/a.png',
    'file://///evil.example/share/a.png',
    'file:///%2Fevil.example/share/a.png',
    'file:///%5Cevil.example/share/a.png',
    'file:////%3F/UNC/evil.example/share/a.png',
    '//evil.example/share/a.png',
    '\\\\evil.example\\share\\a.png',
    '%5C%5Cevil.example%5Cshare%5Ca.png',
  ])('refuses %s before any file call', async (source) => {
    for (const directory of ['C:\\repo', '\\\\nas\\work\\repo']) {
      expect(await inspect(source, directory)).toEqual({ status: 'error', reads: 0 });
    }
  });

  it.each(['//wsl$/Ubuntu/home/me/a.png', '\\\\wsl.localhost\\Ubuntu\\home\\me\\a.png'])('reads %s, which is WSL on this machine', async (source) => {
    for (const directory of ['C:\\repo', '\\\\wsl$\\Ubuntu\\home\\me']) {
      expect((await inspect(source, directory)).status).toBe('missing');
    }
  });

  it.each(['//wsl$.evil.example/share/a.png', '//wsl$/../evil.example/a.png'])('does not take %s for WSL', async (source) => {
    expect(await inspect(source, 'C:\\repo')).toEqual({ status: 'error', reads: 0 });
  });

  it('still reads pictures of a project on a network server', async () => {
    const directory = '\\\\nas\\work\\repo';
    for (const source of ['a.png', '../a.png', 'file:////NAS/work/repo/a.png']) {
      expect(await inspect(source, directory)).toEqual({ status: 'missing', reads: 2 });
    }
  });
});
