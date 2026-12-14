import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RuntimeUrlQuery, RuntimeUrlResolver } from '@openchamber/ui/lib/runtime-url';
import type { SaveFileDownload } from './runtime-files';

const runtimeFetchMock = vi.fn();
const searchFilesMock = vi.fn();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

vi.mock('@openchamber/ui/lib/runtime-fetch', () => ({
  runtimeFetch: runtimeFetchMock,
}));

const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

const toUrl = (path: string, query?: RuntimeUrlQuery): string => {
  const params = query instanceof URLSearchParams ? query : new URLSearchParams();
  const queryString = params.toString();
  return queryString ? `${path}?${queryString}` : path;
};

const urls: RuntimeUrlResolver = {
  api: toUrl,
  authenticatedAsset: toUrl,
  assetWithUrlToken: (path: string, _token: string, query?: RuntimeUrlQuery) => toUrl(path, query),
  auth: toUrl,
  health: (query?: RuntimeUrlQuery) => toUrl('/health', query),
  rawFile: (path: string) => toUrl('/api/fs/raw', new URLSearchParams({ path })),
  sse: toUrl,
  websocket: toUrl,
};

describe('createWebFilesAPI', () => {
  it('sends a request for a path inside a space to that space, whichever folder is open', async () => {
    const { createWebFilesAPI } = await import('./files');
    let open = '/repo';
    const api = createWebFilesAPI({ urls, getDirectory: () => open });
    const directoryOfCall = (index: number) => runtimeFetchMock.mock.calls[index]?.[1]?.headers?.['x-opencode-directory'];
    runtimeFetchMock.mockReset();
    runtimeFetchMock.mockImplementation(async () => Response.json({ path: '/x', entries: [] }));

    // A draft waiting for a space stands on the project's folder and lists the space.
    await api.listDirectory('/spaces/a1b2c3d4e5f6/repo');
    await api.createDirectory('/spaces/a1b2c3d4e5f6/repo/src');
    // A host path keeps the open folder, and a space's own folder keeps itself.
    await api.listDirectory('/repo/src');
    open = '/spaces/a1b2c3d4e5f6/repo';
    await api.listDirectory('/spaces/a1b2c3d4e5f6/repo/src');

    expect([0, 1, 2, 3].map(directoryOfCall)).toEqual([
      '/spaces/a1b2c3d4e5f6', '/spaces/a1b2c3d4e5f6', '/repo', '/spaces/a1b2c3d4e5f6/repo',
    ]);
    runtimeFetchMock.mockReset();
  });

  it('sends a request for a machine\'s file to that machine, whichever folder is open', async () => {
    const { createWebFilesAPI } = await import('./files');
    let open = '/repo';
    const api = createWebFilesAPI({ urls, getDirectory: () => open });
    const directoryOfCall = (index: number) => decodeURIComponent(runtimeFetchMock.mock.calls[index]?.[1]?.headers?.['x-opencode-directory'] ?? '');
    runtimeFetchMock.mockReset();
    runtimeFetchMock.mockImplementation(async () => Response.json({ success: true, path: '/x', entries: [] }));

    await api.writeFile?.('/nodes/a1b2c3d4e5f6/Users/me/repo/a.ts', 'text');
    open = '/nodes/0f0f0f0f0f0f/Users/me/repo';
    await api.writeFile?.('/nodes/a1b2c3d4e5f6/Users/me/repo/a.ts', 'text');
    open = '/nodes/a1b2c3d4e5f6/Users/me/repo';
    await api.writeFile?.('/nodes/a1b2c3d4e5f6/Users/me/repo/a.ts', 'text');

    expect([0, 1, 2].map(directoryOfCall)).toEqual([
      '/nodes/a1b2c3d4e5f6/', '/nodes/a1b2c3d4e5f6/', '/nodes/a1b2c3d4e5f6/Users/me/repo',
    ]);
    expect(runtimeFetchMock.mock.calls[0]?.[1]?.headers?.['x-opencode-directory-encoding']).toBe('uri');
    runtimeFetchMock.mockReset();
  });

  it("turns the machine's own paths in a machine's answers into keys of that machine, and leaves this computer's alone", async () => {
    const { createWebFilesAPI } = await import('./files');
    const key = '/nodes/f0f00f5875a1/home/me/app';
    const api = createWebFilesAPI({ urls, getDirectory: () => '/repo' });
    runtimeFetchMock.mockReset();
    runtimeFetchMock.mockImplementationOnce(async () => Response.json({ path: '/home/me/app', entries: [{ name: 'src', path: '/home/me/app/src', isDirectory: true }] }));
    runtimeFetchMock.mockImplementationOnce(async () => Response.json({ success: true, path: '/home/me/app/notes.md' }));
    runtimeFetchMock.mockImplementationOnce(async () => Response.json({ path: '/repo', entries: [{ name: 'src', path: '/repo/src', isDirectory: true }] }));

    expect(await api.listDirectory(key)).toEqual({ directory: key, entries: [{ name: 'src', path: `${key}/src`, isDirectory: true }] });
    expect((await api.writeFile?.(`${key}/notes.md`, 'x'))?.path).toBe(`${key}/notes.md`);
    expect((await api.listDirectory('/repo')).entries[0]?.path).toBe('/repo/src');
    runtimeFetchMock.mockReset();
  });

  it("keeps a file of this computer on this computer while a machine session is open, with a local folder as its workspace", async () => {
    const { createWebFilesAPI } = await import('./files');
    const { useProjectsStore } = await import('@openchamber/ui/stores/useProjectsStore');
    const projects = useProjectsStore.getState().projects;
    useProjectsStore.setState({ projects: [{ id: 'local', path: '/Users/me/local-project', addedAt: 1, lastOpenedAt: 1 }] });
    let open = '/Users/me/other';
    const api = createWebFilesAPI({ urls, getDirectory: () => open });
    const workspaceOf = (index: number) => runtimeFetchMock.mock.calls[index]?.[1]?.headers?.['x-opencode-directory'];
    runtimeFetchMock.mockReset();
    runtimeFetchMock.mockImplementation(async () => Response.json({ success: true, path: '/x' }));
    try {
      await api.statFile?.('/Users/me/other/a.txt');
      open = '/nodes/f0f00f5875a1/home/me/app';
      await api.writeFile?.('/Users/me/local-project/notes.md', 'x');
      await api.revealPath?.('/Users/me/local-project');
      await api.writeFile?.('/Users/me/elsewhere/notes.md', 'x');
      expect([0, 1, 2, 3].map(workspaceOf)).toEqual([
        '/Users/me/other', '/Users/me/local-project', '/Users/me/local-project', '/Users/me/other',
      ]);
    } finally {
      useProjectsStore.setState({ projects });
      runtimeFetchMock.mockReset();
    }
  });

  it('preserves the directory permission failure contract', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    runtimeFetchMock.mockResolvedValueOnce(Response.json(
      { error: 'Access to directory denied', reason: 'os-permission' },
      { status: 403 },
    ));

    const error = await api.listDirectory('/protected').catch((caught) => caught);

    expect(error).toMatchObject({
      name: 'FilesystemError',
      reason: 'os-permission',
      status: 403,
      message: 'Access to directory denied',
    });
  });

  it('rejects malformed successful directory listings', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    runtimeFetchMock.mockResolvedValueOnce(Response.json({ path: '/workspace' }));

    await expect(api.listDirectory('/workspace')).rejects.toMatchObject({
      reason: 'invalid-response',
    });
  });

  it('forwards respectGitignore only when the caller asks for it', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ path: '/workspace', entries: [] }));
    await api.listDirectory('/workspace', { respectGitignore: true });
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/list', expect.objectContaining({
      query: new URLSearchParams({ path: '/workspace', respectGitignore: 'true' }),
    }));

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ path: '/workspace', entries: [] }));
    await api.listDirectory('/workspace');
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/list', expect.objectContaining({
      query: new URLSearchParams({ path: '/workspace' }),
    }));
  });

  it('uses per-call workspace directory for stat and read requests', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/stale-workspace' });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ path: '/worktree-b/file.txt', isFile: true, size: 12 }));
    await api.statFile?.('/worktree-b/file.txt', { directory: '/worktree-a' });

    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/stat', {
      query: new URLSearchParams({ path: '/worktree-b/file.txt' }),
      signal: expect.any(AbortSignal),
      headers: { 'x-opencode-directory': '/worktree-a' },
    });

    runtimeFetchMock.mockResolvedValueOnce(new Response('content'));
    await api.readFile?.('/worktree-b/file.txt', { directory: '/worktree-a' });

    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/read', {
      query: new URLSearchParams({ path: '/worktree-b/file.txt' }),
      signal: expect.any(AbortSignal),
      cache: 'default',
      headers: { 'x-opencode-directory': '/worktree-a' },
    });

    runtimeFetchMock.mockResolvedValueOnce(new Response('fresh content'));
    await api.readFile?.('/worktree-b/file.txt', { directory: '/worktree-a', fresh: true });

    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/read', {
      query: new URLSearchParams({ path: '/worktree-b/file.txt' }),
      cache: 'no-store',
      signal: expect.any(AbortSignal),
      headers: { 'x-opencode-directory': '/worktree-a' },
    });
  });

  it('sends the workspace directory header for downloads', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/current-workspace' });

    runtimeFetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(api.downloadFile?.('/current-workspace/file.txt')).rejects.toThrow('Download failed');

    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/raw', {
      query: new URLSearchParams({ path: '/current-workspace/file.txt', download: 'true' }),
      headers: { 'x-opencode-directory': '/current-workspace' },
    });
  });

  it('forwards allowOutsideWorkspace for a download of an outside file', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });

    // The request is sent before the response is inspected, so a failed status
    // still proves the query the client built.
    runtimeFetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(api.downloadFile?.('/tmp/model.obj', { allowOutsideWorkspace: true, directory: '/workspace' }))
      .rejects.toThrow('Download failed');

    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/raw', {
      query: new URLSearchParams({ path: '/tmp/model.obj', download: 'true', allowOutsideWorkspace: 'true' }),
      headers: { 'x-opencode-directory': '/workspace' },
    });
  });

  it('waits for the save destination before reading and keeps the original file scope', async () => {
    const { createWebFilesAPI } = await import('./files');
    let picked = deferred<boolean>();
    const fetched = deferred<string>();
    const finished = deferred();
    const { signal } = new AbortController();
    let directory = '/repo';
    const saveFileDownload: SaveFileDownload = async (name, read, transfer) => {
      if (!await picked.promise) return { status: 'canceled' };
      await transfer?.beforeTransfer?.();
      fetched.resolve(`${name}: ${await (await read(signal)).text()}`);
      await finished.promise;
      return { status: 'saved', bytes: 10 };
    };
    const api = createWebFilesAPI({ getDirectory: () => directory, saveFileDownload });
    const options = { allowOutsideWorkspace: true, outsideFileGrant: 'grant' };
    const cancelled = api.downloadFile?.('/tmp/preview.bin', options);
    expect(runtimeFetchMock).not.toHaveBeenCalled();
    picked.resolve(false);
    await expect(cancelled).resolves.toEqual({ status: 'canceled' });
    expect(runtimeFetchMock).not.toHaveBeenCalled();

    picked = deferred<boolean>();
    runtimeFetchMock.mockResolvedValueOnce(new Response('file bytes'));
    let settled = false;
    const beforeTransfer = vi.fn(async () => {});
    const saving = api.downloadFile?.('/tmp/preview.bin', options, { beforeTransfer }).finally(() => { settled = true; });
    directory = '/other-repo';
    picked.resolve(true);
    await expect(fetched.promise).resolves.toBe('preview.bin: file bytes');
    expect(beforeTransfer).toHaveBeenCalledTimes(1);
    expect(runtimeFetchMock).toHaveBeenCalledWith('/api/fs/raw', {
      query: new URLSearchParams({ path: '/tmp/preview.bin', download: 'true', allowOutsideWorkspace: 'true', outsideFileGrant: 'grant' }),
      headers: { 'x-opencode-directory': '/repo' },
      signal,
    });
    expect(settled).toBe(false);
    finished.reject(new Error('write failed'));
    await expect(saving).rejects.toThrow('write failed');
  });

  it('reads an outside file directly without a grant', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const content = Array.from({ length: 100 }, (_, line) => `Line ${line + 1}`).join('\n');
    runtimeFetchMock.mockResolvedValueOnce(new Response(content));

    await expect(api.readFile?.('/tmp/plan.txt', { allowOutsideWorkspace: true }))
      .resolves.toEqual({ path: '/tmp/plan.txt', content });
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/read', {
      query: new URLSearchParams({ path: '/tmp/plan.txt', allowOutsideWorkspace: 'true' }),
      cache: 'default',
      signal: expect.any(AbortSignal),
      headers: { 'x-opencode-directory': '/workspace' },
    });
  });

  it('rejects a stalled file read when its deadline expires', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    runtimeFetchMock.mockImplementationOnce((_path: string, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
    }));
    try {
      const pending = api.readFile?.('/tmp/plan.txt', { allowOutsideWorkspace: true });
      const rejected = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(timeout).toHaveBeenCalledWith(30_000);
      controller.abort(new DOMException('The operation timed out', 'TimeoutError'));
      await rejected;
    } finally {
      timeout.mockRestore();
    }
  });

  it('uploads binary file contents to the active workspace', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const file = new Blob([new Uint8Array([0, 1, 255])]);
    runtimeFetchMock.mockResolvedValueOnce(Response.json({ success: true, path: '/workspace/image.bin' }));

    await api.uploadFile?.('/workspace/image.bin', file, { directory: '/workspace' });

    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/upload', {
      method: 'POST',
      query: { path: '/workspace/image.bin', overwrite: undefined },
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-opencode-directory': '/workspace',
      },
      body: file,
    });
  });

  it('preserves upload conflict details for explicit overwrite handling', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    runtimeFetchMock.mockResolvedValueOnce(Response.json(
      { error: 'File already exists', reason: 'already-exists' },
      { status: 409 },
    ));

    await expect(api.uploadFile?.('/workspace/file.txt', new Blob(['new']))).rejects.toMatchObject({
      reason: 'already-exists',
      status: 409,
    });
  });

  it('creates a file through the create-only route and reports a taken name as a conflict', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    runtimeFetchMock.mockResolvedValueOnce(Response.json(
      { error: 'File already exists', reason: 'already-exists' },
      { status: 409 },
    ));

    await expect(api.createFile?.('/workspace/.env')).rejects.toMatchObject({ reason: 'already-exists', status: 409 });
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-opencode-directory': '/workspace' },
      body: JSON.stringify({ path: '/workspace/.env' }),
    });
  });

  // An older server has no create route and passes it on to OpenCode; falling back to the
  // editor's write would empty a file whose name is taken.
  it.each([
    ['a missing route', () => new Response('Not Found', { status: 404 })],
    ['a page instead of a result', () => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } })],
  ])('reports %s as unsupported without writing the file', async (_case, respond) => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    runtimeFetchMock.mockClear();
    runtimeFetchMock.mockResolvedValueOnce(respond());

    await expect(api.createFile?.('/workspace/.env')).rejects.toMatchObject({ reason: 'unsupported' });
    expect(runtimeFetchMock).toHaveBeenCalledTimes(1);
    expect(runtimeFetchMock.mock.calls[0]?.[0]).toBe('/api/fs/create');
  });

  it('reports a rename onto an existing name as a conflict', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    runtimeFetchMock.mockResolvedValueOnce(Response.json(
      { error: 'Destination already exists', reason: 'already-exists' },
      { status: 409 },
    ));

    await expect(api.rename?.('/workspace/src/a.ts', '/workspace/lib/a.ts')).rejects.toMatchObject({
      reason: 'already-exists',
      status: 409,
    });
  });

  it('opens the native share sheet for downloads in the Capacitor app', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('navigator', {});
    Object.defineProperty(window, 'Capacitor', { configurable: true, value: { isNativePlatform: () => true } });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    runtimeFetchMock.mockResolvedValueOnce(new Response('hello', { headers: { 'Content-Type': 'text/plain' } }));

    await api.downloadFile?.('/workspace/hello.txt');

    expect(share).toHaveBeenCalledWith({ files: [expect.objectContaining({ name: 'hello.txt', type: 'text/plain' })] });
  });

  it('hands downloads to the native FileShare plugin on Android, where WebView has no Web Share API', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const share = vi.fn().mockResolvedValue(undefined);
    const registerPlugin = vi.fn(() => ({ share }));
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('navigator', {});
    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      value: { isNativePlatform: () => true, getPlatform: () => 'android', registerPlugin },
    });
    runtimeFetchMock.mockResolvedValueOnce(new Response('hello', { headers: { 'Content-Type': 'text/plain' } }));

    await api.downloadFile?.('/workspace/hello.txt');

    expect(registerPlugin).toHaveBeenCalledWith('FileShare');
    expect(share).toHaveBeenCalledWith({ fileName: 'hello.txt', mimeType: 'text/plain', data: btoa('hello') });
  });

  it('streams chunks directly to the desktop file download sink before EOF and reports progress', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const writtenChunks: Uint8Array[] = [];
    const progress: Array<{ receivedBytes: number; totalBytes: number | null }> = [];
    const open = vi.fn(async () => ({ status: 'opened' as const, id: 'dl-1', savePath: '/tmp/out/big.bin' }));
    const firstWriteDone = deferred();
    const fetchStarted = deferred();
    const write = vi.fn(async (_id: string, chunk: Uint8Array) => {
      writtenChunks.push(new Uint8Array(chunk));
      if (writtenChunks.length === 1) firstWriteDone.resolve();
      return { status: 'ok' as const, bytesWritten: writtenChunks.reduce((n, c) => n + c.byteLength, 0) };
    });
    const finish = vi.fn(async () => ({ status: 'ok' as const, savePath: '/tmp/out/big.bin', bytesWritten: 1024 * 1024 }));
    const abort = vi.fn(async () => true);

    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: { fileDownload: { open, write, finish, abort } },
    });

    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
      },
    });
    const total = 1024 * 1024;
    runtimeFetchMock.mockImplementationOnce(async () => {
      fetchStarted.resolve();
      return new Response(body, {
        status: 200,
        headers: { 'Content-Length': String(total) },
      });
    });

    const pending = api.downloadFile?.('/workspace/big.bin', undefined, {
      onProgress: (p) => progress.push({ ...p }),
    });

    await fetchStarted.promise;
    expect(open).toHaveBeenCalledWith('big.bin');

    streamController.enqueue(new Uint8Array(512 * 1024).fill(7));
    await firstWriteDone.promise;
    expect(write).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
    expect(progress.some((p) => p.receivedBytes === 512 * 1024 && p.totalBytes === total)).toBe(true);

    streamController.enqueue(new Uint8Array(512 * 1024).fill(9));
    streamController.close();

    const result = await pending;
    expect(result).toEqual({ status: 'saved', path: '/tmp/out/big.bin', bytes: total });
    expect(write).toHaveBeenCalledTimes(2);
    expect(finish).toHaveBeenCalledWith('dl-1');
    expect(abort).not.toHaveBeenCalled();
  });

  it('aborts the desktop sink and removes temp data when canceled mid-stream', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const open = vi.fn(async () => ({ status: 'opened' as const, id: 'dl-cancel', savePath: '/tmp/cancel.bin' }));
    const write = vi.fn(async () => ({ status: 'ok' as const, bytesWritten: 4 }));
    const finish = vi.fn(async () => ({ status: 'ok' as const, savePath: '/tmp/cancel.bin', bytesWritten: 4 }));
    const abort = vi.fn(async () => true);

    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: { fileDownload: { open, write, finish, abort } },
    });

    const controller = new AbortController();
    const firstChunkRead = deferred();
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        streamController = c;
      },
    });
    runtimeFetchMock.mockResolvedValueOnce(new Response(body, {
      status: 200,
      headers: { 'Content-Length': '1000' },
    }));

    const pending = api.downloadFile?.('/workspace/cancel.bin', undefined, {
      signal: controller.signal,
      onProgress: () => firstChunkRead.resolve(),
    });
    streamController.enqueue(new Uint8Array([1, 2, 3, 4]));
    await firstChunkRead.promise;
    controller.abort(new DOMException('Canceled', 'AbortError'));

    await expect(pending).resolves.toEqual({ status: 'canceled' });
    expect(finish).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledWith('dl-cancel');
  });

  it('aborts the desktop sink and reports interrupted when the stream truncates before Content-Length', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const open = vi.fn(async () => ({ status: 'opened' as const, id: 'dl-trunc', savePath: '/tmp/trunc.bin' }));
    const write = vi.fn(async () => ({ status: 'ok' as const, bytesWritten: 4 }));
    const finish = vi.fn(async () => ({ status: 'ok' as const, savePath: '/tmp/trunc.bin', bytesWritten: 4 }));
    const abort = vi.fn(async () => true);

    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: { fileDownload: { open, write, finish, abort } },
    });

    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2, 3, 4]));
        c.close();
      },
    });
    runtimeFetchMock.mockResolvedValueOnce(new Response(body, {
      status: 200,
      headers: { 'Content-Length': '100' },
    }));

    await expect(api.downloadFile?.('/workspace/trunc.bin')).rejects.toMatchObject({
      reason: 'interrupted',
      receivedBytes: 4,
      totalBytes: 100,
    });
    expect(finish).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledWith('dl-trunc');
  });

  it('keeps a desktop save that a cancel reaches while finish is committing', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const finishStarted = deferred();
    const finishGate = deferred();
    const open = vi.fn(async () => ({ status: 'opened' as const, id: 'dl-late', savePath: '/tmp/late.bin' }));
    const write = vi.fn(async () => ({ status: 'ok' as const, bytesWritten: 4 }));
    const finish = vi.fn(async () => {
      finishStarted.resolve();
      await finishGate.promise;
      return { status: 'ok' as const, savePath: '/tmp/late.bin', bytesWritten: 4 };
    });
    const abort = vi.fn(async () => true);
    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: { fileDownload: { open, write, finish, abort } },
    });
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2, 3, 4]));
        c.close();
      },
    });
    runtimeFetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'Content-Length': '4' } }));

    const controller = new AbortController();
    const onCommitStart = vi.fn();
    const pending = api.downloadFile?.('/workspace/late.bin', undefined, { signal: controller.signal, onCommitStart });
    await finishStarted.promise;
    expect(onCommitStart).toHaveBeenCalledTimes(1);
    controller.abort(new DOMException('Canceled', 'AbortError'));
    finishGate.resolve();

    await expect(pending).resolves.toEqual({ status: 'saved', path: '/tmp/late.bin', bytes: 4 });
    expect(abort).not.toHaveBeenCalled();
  });

  it('reports canceled when the desktop sink cancels the save before committing it', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const open = vi.fn(async () => ({ status: 'opened' as const, id: 'dl-sink-cancel', savePath: '/tmp/x.bin' }));
    const write = vi.fn(async () => ({ status: 'ok' as const, bytesWritten: 2 }));
    const finish = vi.fn(async () => ({ status: 'canceled' as const }));
    const abort = vi.fn(async () => true);
    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: { fileDownload: { open, write, finish, abort } },
    });
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2]));
        c.close();
      },
    });
    runtimeFetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'Content-Length': '2' } }));

    await expect(api.downloadFile?.('/workspace/x.bin')).resolves.toEqual({ status: 'canceled' });
    expect(abort).not.toHaveBeenCalled();
  });

  it('returns canceled without fetching when the desktop save dialog is canceled', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const open = vi.fn(async () => ({ status: 'canceled' as const }));
    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: { fileDownload: { open, write: vi.fn(), finish: vi.fn(), abort: vi.fn() } },
    });

    await expect(api.downloadFile?.('/workspace/skip.bin')).resolves.toEqual({ status: 'canceled' });
    expect(runtimeFetchMock).not.toHaveBeenCalled();
  });

  it('delegates direct web browser downloads to an authenticated raw URL with workspace directory', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const clicked: Array<{ href: string; download: string }> = [];
    const fakeAnchor = {
      href: '',
      download: '',
      rel: '',
      click() { clicked.push({ href: this.href, download: this.download }); },
    };
    vi.stubGlobal('window', { location: { origin: 'http://localhost:5180', href: 'http://localhost:5180/' } });
    vi.stubGlobal('document', {
      createElement: () => fakeAnchor,
      body: { appendChild: () => {}, removeChild: () => {} },
    });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ path: '/workspace/archive.tar.gz', isFile: true, size: 1024 }));

    const result = await api.downloadFile?.('/workspace/archive.tar.gz');
    expect(result).toEqual({ status: 'delegated' });
    expect(runtimeFetchMock).toHaveBeenCalledTimes(1);
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/stat', expect.objectContaining({
      query: new URLSearchParams({ path: '/workspace/archive.tar.gz' }),
      headers: { 'x-opencode-directory': '/workspace' },
    }));
    expect(clicked).toEqual([{
      href: '/api/fs/raw?path=%2Fworkspace%2Farchive.tar.gz&download=true&directory=%2Fworkspace',
      download: 'archive.tar.gz',
    }]);
  });

  it('streams directly to showSaveFilePicker when web cannot delegate to a browser URL', async () => {
    const { createWebFilesAPI } = await import('./files');
    const { setRuntimeExtraHeaders } = await import('@openchamber/ui/lib/runtime-auth');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const written: Uint8Array[] = [];
    const close = vi.fn(async () => {});
    const abort = vi.fn(async () => {});
    const showSaveFilePicker = vi.fn(async () => ({
      createWritable: async () => ({
        write: async (chunk: Uint8Array) => { written.push(new Uint8Array(chunk)); },
        close,
        abort,
      }),
    }));
    vi.stubGlobal('window', {
      location: { origin: 'https://app.example', href: 'https://app.example/' },
      showSaveFilePicker,
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
    });

    setRuntimeExtraHeaders({ 'CF-Access-Client-Id': 'id' });
    try {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array([10, 20, 30]));
          c.close();
        },
      });
      runtimeFetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'Content-Length': '3' } }));

      const result = await api.downloadFile?.('/workspace/secret.bin');
      expect(result).toEqual({ status: 'saved', bytes: 3 });
      expect(showSaveFilePicker).toHaveBeenCalledWith({ suggestedName: 'secret.bin' });
      expect(written).toEqual([new Uint8Array([10, 20, 30])]);
      expect(close).toHaveBeenCalledTimes(1);
      expect(abort).not.toHaveBeenCalled();
    } finally {
      setRuntimeExtraHeaders(null);
    }
  });

  it('keeps a save-picker save that a cancel reaches while the file is being closed', async () => {
    const { createWebFilesAPI } = await import('./files');
    const { setRuntimeExtraHeaders } = await import('@openchamber/ui/lib/runtime-auth');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const closeStarted = deferred();
    const closeGate = deferred();
    const close = vi.fn(async () => {
      closeStarted.resolve();
      await closeGate.promise;
    });
    const abort = vi.fn(async () => {});
    vi.stubGlobal('window', {
      location: { origin: 'https://app.example', href: 'https://app.example/' },
      showSaveFilePicker: vi.fn(async () => ({
        createWritable: async () => ({ write: async () => {}, close, abort }),
      })),
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
    });

    setRuntimeExtraHeaders({ 'CF-Access-Client-Id': 'id' });
    try {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array([1, 2, 3]));
          c.close();
        },
      });
      runtimeFetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'Content-Length': '3' } }));
      const controller = new AbortController();
      const pending = api.downloadFile?.('/workspace/slow-close.bin', undefined, { signal: controller.signal });
      await closeStarted.promise;
      controller.abort(new DOMException('Canceled', 'AbortError'));
      closeGate.resolve();

      await expect(pending).resolves.toEqual({ status: 'saved', bytes: 3 });
      expect(abort).not.toHaveBeenCalled();
    } finally {
      setRuntimeExtraHeaders(null);
    }
  });

  it('completes transparently decompressed cross-origin downloads when Content-Encoding is hidden by CORS', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const written: Uint8Array[] = [];
    const progressEvents: Array<{ receivedBytes: number; totalBytes: number | null }> = [];
    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: {
        fileDownload: {
          open: async () => ({ status: 'opened', id: 'dl-gzip', savePath: '/Users/me/Downloads/log.txt' }),
          write: async (_id: string, chunk: Uint8Array) => {
            written.push(new Uint8Array(chunk));
            return { status: 'ok', bytesWritten: written.reduce((sum, c) => sum + c.byteLength, 0) };
          },
          finish: async () => ({ status: 'ok', savePath: '/Users/me/Downloads/log.txt', bytesWritten: 100 }),
          abort: async () => true,
        },
      },
    });

    const decompressed = new Uint8Array(100).fill(65);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(decompressed);
        c.close();
      },
    });
    // Simulate a reverse proxy whose gzip Content-Length (20) is visible while Content-Encoding was hidden by CORS.
    runtimeFetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'Content-Length': '20' } }));

    const result = await api.downloadFile?.('/workspace/log.txt', undefined, {
      onProgress: (p) => progressEvents.push(p),
    });
    expect(result).toEqual({ status: 'saved', path: '/Users/me/Downloads/log.txt', bytes: 100 });
    expect(progressEvents.every((p) => p.totalBytes === null || p.receivedBytes <= p.totalBytes)).toBe(true);
  });

  it('slices oversized chunks below the desktop IPC write cap and preserves the directory captured before dialog/queue wait', async () => {
    const { createWebFilesAPI } = await import('./files');
    let currentDir = '/project-a';
    const api = createWebFilesAPI({ urls, getDirectory: () => currentDir });
    const chunkSizes: number[] = [];
    let releaseDialog!: () => void;
    const dialogGate = new Promise<void>((resolve) => { releaseDialog = resolve; });

    vi.stubGlobal('window', {
      __OPENCHAMBER_DESKTOP__: {
        fileDownload: {
          open: async () => {
            await dialogGate;
            return { status: 'opened', id: 'dl-big', savePath: '/tmp/big.bin' };
          },
          write: async (_id: string, chunk: Uint8Array) => {
            chunkSizes.push(chunk.byteLength);
            return { status: 'ok', bytesWritten: chunkSizes.reduce((s, n) => s + n, 0) };
          },
          finish: async () => ({ status: 'ok', savePath: '/tmp/big.bin', bytesWritten: 5 * 1024 * 1024 }),
          abort: async () => true,
        },
      },
    });

    const oversized = new Uint8Array(5 * 1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(oversized);
        c.close();
      },
    });
    runtimeFetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'Content-Length': String(oversized.byteLength) } }));

    const downloadPromise = api.downloadFile?.('/project-a/big.bin');
    // Switch active project while the save dialog is still open.
    currentDir = '/project-b';
    releaseDialog();

    const result = await downloadPromise;
    expect(result).toEqual({ status: 'saved', path: '/tmp/big.bin', bytes: oversized.byteLength });
    expect(chunkSizes.length).toBe(3);
    expect(chunkSizes.every((size) => size <= 2 * 1024 * 1024)).toBe(true);
    expect(runtimeFetchMock).toHaveBeenCalledWith('/api/fs/raw', expect.objectContaining({
      headers: { 'x-opencode-directory': '/project-a' },
    }));
  });

  it('cancels and aborts desktop sink without fetching if the runtime endpoint switches before transfer starts', async () => {
    const { createWebFilesAPI } = await import('./files');
    const { switchRuntimeEndpoint } = await import('@openchamber/ui/lib/runtime-switch');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace' });
    const abort = vi.fn(async () => true);
    let releaseDialog!: () => void;
    const dialogGate = new Promise<void>((resolve) => { releaseDialog = resolve; });

    vi.stubGlobal('window', {
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
      __OPENCHAMBER_DESKTOP__: {
        fileDownload: {
          open: async () => {
            await dialogGate;
            return { status: 'opened', id: 'dl-switch', savePath: '/tmp/host-a.bin' };
          },
          write: vi.fn(),
          finish: vi.fn(),
          abort,
        },
      },
    });

    switchRuntimeEndpoint({ apiBaseUrl: 'http://host-a.test:3000', runtimeKey: 'host:a' });
    const run = api.downloadFile?.('/workspace/host-a.bin');
    switchRuntimeEndpoint({ apiBaseUrl: 'http://host-b.test:3000', runtimeKey: 'host:b' });
    releaseDialog();

    const result = await run;
    expect(result).toEqual({ status: 'canceled' });
    expect(abort).toHaveBeenCalledWith('dl-switch');
    expect(runtimeFetchMock).not.toHaveBeenCalled();
  });

  it('skips bare cross-origin anchor delegation for upstream space/node files so the filename is preserved', async () => {
    const { createWebFilesAPI } = await import('./files');
    const crossUrls: RuntimeUrlResolver = {
      ...urls,
      api: (path, query) => `https://remote.example:3000${toUrl(path, query)}`,
      authenticatedAsset: (path, query) => `https://remote.example:3000${toUrl(path, query)}`,
    };
    const api = createWebFilesAPI({ urls: crossUrls, getDirectory: () => '/spaces/a1b2c3d4e5f6/repo' });
    const showSaveFilePicker = vi.fn(async () => ({
      createWritable: async () => ({
        write: async () => {},
        close: async () => {},
        abort: async () => {},
      }),
    }));
    vi.stubGlobal('window', {
      location: { origin: 'https://app.example', href: 'https://app.example/' },
      showSaveFilePicker,
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
    });

    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2, 3, 4]));
        c.close();
      },
    });
    runtimeFetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'Content-Length': '4' } }));

    const result = await api.downloadFile?.('/spaces/a1b2c3d4e5f6/repo/report.csv');
    expect(result).toEqual({ status: 'saved', bytes: 4 });
    expect(showSaveFilePicker).toHaveBeenCalledWith({ suggestedName: 'report.csv' });
  });

  it('delegates file search to file.find and maps hits', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace', searchFiles: searchFilesMock });
    searchFilesMock.mockResolvedValueOnce([
      { name: 'package.json', path: '/workspace/package.json', relativePath: 'package.json' },
    ]);

    const results = await api.search({ directory: '/workspace', query: 'package', maxResults: 40 });

    expect(searchFilesMock).toHaveBeenCalledWith('package', {
      directory: '/workspace',
      limit: 40,
      type: 'file',
    });
    expect(results).toEqual([{ path: '/workspace/package.json', preview: ['package.json'] }]);
  });

  it('propagates search failures instead of returning empty', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/workspace', searchFiles: searchFilesMock });
    searchFilesMock.mockRejectedValueOnce(new Error('gone'));

    await expect(api.search({ directory: '/workspace', query: 'package' })).rejects.toThrow('gone');
    expect(searchFilesMock).toHaveBeenCalledWith('package', {
      directory: '/workspace',
      limit: undefined,
      type: 'file',
    });
  });

  it('requests toggle supplements in the requested workspace and parses paths', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ getDirectory: () => '/other', searchFiles: searchFilesMock });
    runtimeFetchMock.mockResolvedValueOnce(Response.json({ files: [
      { path: 'C:\\repo\\build\\ignored.ts', relativePath: 'build/ignored.ts' },
    ] }));

    expect(await api.search({ directory: 'C:/repo', query: 'ignored', maxResults: 25, includeHidden: true, respectGitignore: false }))
      .toEqual([{ path: 'C:/repo/build/ignored.ts', preview: ['build/ignored.ts'] }]);
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/fs/search', {
      query: new URLSearchParams({ query: 'ignored', directory: 'C:/repo', limit: '25', includeHidden: 'true', respectGitignore: 'false' }),
      headers: { 'x-opencode-directory': 'C:/repo' },
    });
    expect(searchFilesMock).not.toHaveBeenCalled();
  });

  it('rejects failed and malformed supplemental search responses', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({});
    const payload = { directory: '/repo', query: 'x', includeHidden: true };
    runtimeFetchMock.mockResolvedValueOnce(Response.json({ error: 'search failed' }, { status: 500 }));
    await expect(api.search(payload)).rejects.toThrow('search failed');
    runtimeFetchMock.mockResolvedValueOnce(Response.json({}));
    await expect(api.search(payload)).rejects.toMatchObject({ reason: 'invalid-response' });
  });
});

describe('createWebFilesAPI.searchContents', () => {
  const request = () => {
    const [url, init] = runtimeFetchMock.mock.calls.at(-1) ?? [];
    return { url, init };
  };

  it('sends the search as the server expects and parses the matches', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/elsewhere' });
    runtimeFetchMock.mockResolvedValueOnce(Response.json({
      matches: [{ path: 'C:\\repo\\src\\a.ts', relativePath: 'src/a.ts', line: 3, column: 7, text: 'const needle', ranges: [[6, 12]], cutStart: false }],
      stopped: 'limit',
    }));
    const abort = new AbortController();

    const outcome = await api.searchContents!({
      directory: '/repo', query: 'needle', regex: true, limit: 50, includeHidden: true, respectGitignore: false, signal: abort.signal,
    });

    const { url, init } = request();
    expect(url).toBe('/api/fs/find-in-files');
    expect(Object.fromEntries(init.query)).toEqual({ query: 'needle', regex: 'true', limit: '50', includeHidden: 'true', respectGitignore: 'false' });
    expect(init.headers).toEqual({ 'x-opencode-directory': '/repo' });
    expect(init.signal).toBe(abort.signal);
    expect(outcome).toEqual({
      status: 'ok',
      stopped: 'limit',
      matches: [{ path: 'C:/repo/src/a.ts', relativePath: 'src/a.ts', line: 3, column: 7, text: 'const needle', ranges: [[6, 12]], cutStart: false }],
    });
  });

  it('leaves default options out of the query', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/repo' });
    runtimeFetchMock.mockResolvedValueOnce(Response.json({ matches: [], stopped: null }));

    await api.searchContents!({ directory: '/repo', query: 'needle', regex: false });

    expect(Object.fromEntries(request().init.query)).toEqual({ query: 'needle', regex: 'false' });
  });

  it('turns the server’s unavailable and invalid-pattern answers into outcomes', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/repo' });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ error: 'no ripgrep', reason: 'search-unavailable' }, { status: 501 }));
    expect(await api.searchContents!({ directory: '/repo', query: 'x', regex: false })).toEqual({ status: 'unavailable' });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ error: 'unclosed group', reason: 'invalid-pattern' }, { status: 400 }));
    expect(await api.searchContents!({ directory: '/repo', query: '(', regex: true })).toEqual({ status: 'invalid-pattern', message: 'unclosed group' });
  });

  it('rejects other failures and malformed successes instead of answering no matches', async () => {
    const { createWebFilesAPI } = await import('./files');
    const api = createWebFilesAPI({ urls, getDirectory: () => '/repo' });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ error: 'ripgrep exited with code 2', reason: 'search-failed' }, { status: 500 }));
    await expect(api.searchContents!({ directory: '/repo', query: 'x', regex: false })).rejects.toMatchObject({ message: 'ripgrep exited with code 2', status: 500 });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ matches: [{ path: '/a' }] }));
    await expect(api.searchContents!({ directory: '/repo', query: 'x', regex: false })).rejects.toMatchObject({ reason: 'invalid-response' });
  });
});
