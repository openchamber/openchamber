import { EventEmitter } from 'events';
import { Readable, Writable } from 'node:stream';
import path from 'path';
import { copyFile, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import * as nativeFs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFileSync, spawn as nodeSpawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mintOutsideFileGrant } from './outside-file-grants.js';
import { registerFsRoutes } from './routes.js';
import { killCommandTree, runCommandInDirectory } from './exec-command.js';
import { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';

const createRouteRegistry = () => {
  const routes = new Map();
  return {
    app: {
      get(routePath, handler) {
        routes.set(`GET ${routePath}`, handler);
      },
      post(routePath, handler) {
        routes.set(`POST ${routePath}`, handler);
      },
    },
    getRoute(method, routePath) {
      return routes.get(`${method} ${routePath}`);
    },
  };
};

const createMockResponse = () => {
  let statusCode = 200;
  let body = null;
  const headers = new Map();
  return {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
    type() {
      return this;
    },
    send(payload) {
      body = payload;
      return this;
    },
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    getHeader(name) {
      return headers.get(name.toLowerCase());
    },
    on() {
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  };
};

// Fake child process: emits the configured output then closes with the given code.
const createSpawn = ({ stdoutByCommand = {}, chunksByCommand = {}, exitCode = 0, scheduleClose = queueMicrotask } = {}) => {
  const calls = [];
  const spawn = vi.fn((_shell, args) => {
    const command = args[args.length - 1];
    calls.push(command);
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    scheduleClose(() => {
      const out = stdoutByCommand[command];
      if (out) child.stdout.emit('data', Buffer.from(out));
      for (const [stream, chunk] of chunksByCommand[command] ?? []) child[stream].emit('data', chunk);
      child.emit('close', exitCode, null);
    }, command);
    return child;
  });
  return { spawn, calls };
};

const registerExec = ({ spawn, register = registerFsRoutes }) => {
  const { app, getRoute } = createRouteRegistry();
  register(app, {
    os: { homedir: () => '/home/user' },
    path,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      stat: async () => ({ isDirectory: () => true }),
    },
    spawn,
    crypto: { randomUUID: (() => { let n = 0; return () => `job-${n++}`; })() },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory: async () => ({ directory: '/repo' }),
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return {
    post: getRoute('POST', '/api/fs/exec'),
    read(jobId) {
      const res = createMockResponse();
      getRoute('GET', '/api/fs/exec/:jobId')({ params: { jobId } }, res);
      return parseExecResponse(res);
    },
  };
};

const registerWrite = (fsPromises) => {
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      ...fsPromises,
    },
    spawn: vi.fn(),
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory: async () => ({ directory: '/repo' }),
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return getRoute('POST', '/api/fs/write');
};

const registerUpload = (fsPromises) => {
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => {
        if (targetPath === '/repo') return targetPath;
        throw Object.assign(new Error('not found'), { code: 'ENOENT' });
      },
      stat: async () => ({ isDirectory: () => false }),
      ...fsPromises,
    },
    spawn: vi.fn(),
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory: async () => ({ directory: '/repo' }),
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return getRoute('POST', '/api/fs/upload');
};

const registerRead = (fsPromises, resolveProjectDirectory = async () => ({ directory: '/repo' })) => {
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      ...fsPromises,
    },
    spawn: vi.fn(),
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory,
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return getRoute('GET', '/api/fs/read');
};

const registerStat = (fsPromises, resolveProjectDirectory = async () => ({ directory: '/repo' })) => {
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      ...fsPromises,
    },
    spawn: vi.fn(),
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory,
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return getRoute('GET', '/api/fs/stat');
};

const registerRaw = (fsPromises) => {
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      ...fsPromises,
    },
    spawn: vi.fn(),
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory: async () => ({ directory: '/repo' }),
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return getRoute('GET', '/api/fs/raw');
};

const registerMkdir = (fsPromises) => {
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      ...fsPromises,
    },
    spawn: vi.fn(),
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory: async () => ({ directory: '/repo' }),
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return getRoute('POST', '/api/fs/mkdir');
};

const registerClone = ({ fsPromises = {}, cloneRepository = vi.fn(), spawn = vi.fn() } = {}) => {
  const missing = Object.assign(new Error('not found'), { code: 'ENOENT' });
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      stat: vi.fn(async () => { throw missing; }),
      access: vi.fn(async () => { throw missing; }),
      ...fsPromises,
    },
    spawn,
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory: async () => ({ directory: '/repo' }),
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
    cloneRepository,
  });
  return { handler: getRoute('POST', '/api/fs/clone'), cloneRepository, spawn };
};

const registerReveal = ({ fsPromises, spawn, platform = 'linux', method = 'POST' }) => {
  const { app, getRoute } = createRouteRegistry();
  registerFsRoutes(app, {
    os: { homedir: () => '/home/user' },
    path: path.posix,
    fsPromises: {
      realpath: async (targetPath) => targetPath,
      ...fsPromises,
    },
    spawn,
    platform,
    crypto: { randomUUID: () => 'job-0' },
    normalizeDirectoryPath: (p) => p,
    resolveProjectDirectory: async () => ({ directory: '/repo' }),
    buildAugmentedPath: () => '/usr/bin',
    resolveGitBinaryForSpawn: () => 'git',
    openchamberUserConfigRoot: '/home/user/.config',
  });
  return getRoute(method, '/api/fs/reveal');
};

// A successful exec response is sent as its already-encoded JSON body; parse it
// so tests read the payload, and keep the raw text for byte-level comparisons.
const parseExecResponse = (res) => ({
  statusCode: res.statusCode,
  raw: typeof res.body === 'string' ? res.body : undefined,
  body: typeof res.body === 'string' ? JSON.parse(res.body) : res.body,
});

const callExec = async ({ post }, body) => {
  const res = createMockResponse();
  await post({ body }, res);
  return parseExecResponse(res);
};

const callWrite = async (handler, body) => {
  const res = createMockResponse();
  await handler({ body }, res);
  return res;
};

const callUpload = async (handler, {
  body = Buffer.from('upload'),
  chunks,
  includeContentLength = true,
  path: filePath = '/repo/file.bin',
  overwrite = false,
} = {}) => {
  const res = createMockResponse();
  const uploadChunks = chunks ?? [body];
  const headers = { 'content-type': 'application/octet-stream' };
  if (includeContentLength) headers['content-length'] = String(body.length);
  const req = {
    headers,
    query: { path: filePath, overwrite: overwrite ? 'true' : undefined },
    async *[Symbol.asyncIterator]() {
      yield* uploadChunks;
    },
  };
  await handler(req, res);
  return res;
};

const callRead = async (handler, query) => {
  const res = createMockResponse();
  await handler({ query }, res);
  return res;
};

const createStreamingResponse = () => {
  const chunks = [];
  const headers = new Map();
  let statusCode = 200;
  const res = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  Object.assign(res, {
    status(code) { statusCode = code; return res; },
    json(payload) { return res.end(JSON.stringify(payload)); },
    type() { return res; },
    send(payload) { return res.end(payload); },
    setHeader(name, value) { headers.set(name.toLowerCase(), value); return res; },
    getHeader(name) { return headers.get(name.toLowerCase()); },
  });
  return {
    res,
    getHeader: res.getHeader,
    finished: new Promise((resolve) => res.on('finish', resolve)),
    get statusCode() { return statusCode; },
    get body() { return Buffer.concat(chunks).toString('utf8'); },
  };
};

// File bytes as `fs/promises` hands them to the raw route: an open handle that streams a span.
const openBytes = (bytes) => vi.fn(async () => ({
  createReadStream: ({ start, end }) => Readable.from([bytes.subarray(start, end + 1)]),
}));

const callRaw = async (handler, query) => {
  const response = createStreamingResponse();
  await handler({ query }, response.res);
  await response.finished;
  return response;
};

const callMkdir = async (handler, body) => {
  const res = createMockResponse();
  await handler({ body }, res);
  return res;
};

const callClone = async (handler, body) => {
  const res = createMockResponse();
  await handler({ body: { unverifiedConfirmed: true, ...body } }, res);
  return res;
};

const callReveal = async (handler, body) => {
  const res = createMockResponse();
  await handler({ body }, res);
  return res;
};

describe('revert restore filesystem route', () => {
  it('finds a local collision and refuses to inspect an external OpenCode on the local filesystem', async () => {
    const directory = await nativeFs.realpath(await mkdtemp(path.join(tmpdir(), 'oc-revert-check-')));
    try {
      await mkdir(path.join(directory, '.git'));
      await mkdir(path.join(directory, 'exports'));
      await writeFile(path.join(directory, 'exports/report.csv'), 'keep');
      let sharedFilesystem = true;
      const { app, getRoute } = createRouteRegistry();
      registerFsRoutes(app, {
        os: { homedir: () => directory }, path, fsPromises: nativeFs, spawn: vi.fn(),
        crypto: { randomUUID: () => 'test' }, normalizeDirectoryPath: (value) => value,
        resolveProjectDirectory: async () => ({ directory }),
        openCodeSharesFilesystem: () => sharedFilesystem,
        buildAugmentedPath: () => '/usr/bin', resolveGitBinaryForSpawn: () => 'git',
        openchamberUserConfigRoot: path.join(directory, '.config'),
      });
      const route = getRoute('POST', '/api/fs/reverted-folders/check-restore');
      const request = { body: { files: ['exports'] } };
      const local = createMockResponse();
      await route(request, local);
      expect(local.body).toEqual({ collision: 'exports', paths: [] });

      sharedFilesystem = false;
      const remote = createMockResponse();
      await route(request, remote);
      expect(remote.statusCode).toBe(501);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('fs clone', () => {
  it('rejects legacy clients without explicit confirmation before filesystem or Git work', async () => {
    const stat = vi.fn();
    const { handler, cloneRepository } = registerClone({ fsPromises: { stat } });
    for (const unverifiedConfirmed of [undefined, false, 'true']) {
      const res = await callClone(handler, { remoteUrl: 'https://example.com/repo.git', destinationPath: '/new/repo', unverifiedConfirmed });
      expect(res.statusCode).toBe(409);
      expect(res.body.code).toBe('GIT_NETWORK_OPERATION_REQUIRED');
    }
    expect(stat).not.toHaveBeenCalled();
    expect(cloneRepository).not.toHaveBeenCalled();
  });

  it('returns a retained-checkout setup response rather than a clone error after binding failure', async () => {
    const { handler } = registerClone({ cloneRepository: async () => ({ state: 'partial', operationId: 'clone-one', completedSteps: ['checked-out'] }) });
    const res = await callClone(handler, { remoteUrl: 'https://example.com/repo.git', destinationPath: '/new/repo' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: false, state: 'partial', setupRequired: true, path: '/new/repo', operationId: 'clone-one' });
  });
  it('delegates the exact resolved destination and selected identity without spawning Git', async () => {
    const cloneRepository = vi.fn(async () => ({ state: 'succeeded', output: 'cloned' }));
    const registered = registerClone({ cloneRepository });

    const res = await callClone(registered.handler, {
      remoteUrl: 'https://example.com/team/repository.git',
      destinationPath: '/workspace/repos/repository',
      gitIdentityId: 'identity-one',
    });

    expect(cloneRepository).toHaveBeenCalledWith({
      unverifiedConfirmed: true,
      remoteUrl: 'https://example.com/team/repository.git',
      destinationPath: '/workspace/repos/repository',
      gitIdentityId: 'identity-one',
    });
    expect(res.body).toEqual({ success: true, path: '/workspace/repos/repository', output: 'cloned' });
    expect(registered.spawn).not.toHaveBeenCalled();
  });

  it('infers the repository name for a trailing separator', async () => {
      const cloneRepository = vi.fn(async () => ({ state: 'succeeded' }));
      const { handler } = registerClone({ cloneRepository });

      const res = await callClone(handler, {
        remoteUrl: 'git@example.com:team/repository.git',
        destinationPath: '/workspace/clones/',
      });

      expect(cloneRepository).toHaveBeenCalledWith({
      unverifiedConfirmed: true,
      remoteUrl: 'git@example.com:team/repository.git',
      destinationPath: '/workspace/clones/repository',
      gitIdentityId: undefined,
      });
      expect(res.body).toEqual({ success: true, path: '/workspace/clones/repository', output: '' });
  });

  it('infers the repository name when destinationPath names an existing directory', async () => {
    const cloneRepository = vi.fn(async () => ({ state: 'succeeded' }));
    const { handler } = registerClone({
      cloneRepository,
      fsPromises: {
        stat: vi.fn(async (targetPath) => {
          if (targetPath === '/workspace/clones') return { isDirectory: () => true };
          throw Object.assign(new Error('not found'), { code: 'ENOENT' });
        }),
      },
    });

    await callClone(handler, {
      remoteUrl: 'https://example.com/team/repository.git',
      destinationPath: '/workspace/clones',
    });

    expect(cloneRepository).toHaveBeenCalledWith(expect.objectContaining({
      destinationPath: '/workspace/clones/repository',
    }));
  });

  it('treats a blank legacy identity selection as no identity', async () => {
    const cloneRepository = vi.fn(async () => ({ state: 'succeeded' }));
    const { handler } = registerClone({ cloneRepository });

    await callClone(handler, {
      remoteUrl: 'https://example.com/team/repository.git',
      destinationPath: '/workspace/repository',
      gitIdentityId: '   ',
    });

    expect(cloneRepository).toHaveBeenCalledWith(expect.objectContaining({ gitIdentityId: undefined }));
  });

  it('returns 409 without delegating when the exact clone target exists', async () => {
    const cloneRepository = vi.fn();
    const { handler, spawn } = registerClone({
      cloneRepository,
      fsPromises: {
        stat: vi.fn(async () => ({ isDirectory: () => false })),
        access: vi.fn(async () => undefined),
      },
    });

    const res = await callClone(handler, {
      remoteUrl: 'https://example.com/team/repository.git',
      destinationPath: '/workspace/repository',
    });

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'Destination path already exists' });
    expect(cloneRepository).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it('redacts clone failures and does not log or spawn from the route', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const remoteUrl = 'https://user:secret@example.com/team/repository.git';
    const destinationPath = '/private/work/repository';
    const cloneRepository = vi.fn(async () => ({
      state: 'failed',
      error: { code: 'TRANSPORT_FAILED', message: `failed ${remoteUrl} at ${destinationPath}` },
    }));
    const { handler, spawn } = registerClone({ cloneRepository });

    const res = await callClone(handler, { remoteUrl, destinationPath });

    expect(res.statusCode).toBe(500);
    expect(res.body.error).not.toContain('secret');
    expect(res.body.error).not.toContain(destinationPath);
    expect(error).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('maps invalid clone endpoints to a safe 400', async () => {
    const cloneRepository = vi.fn(async () => {
      throw Object.assign(new Error('private parser detail'), {
        code: 'INVALID_GIT_NETWORK_OPERATION',
        status: 400,
      });
    });
    const { handler } = registerClone({ cloneRepository });

    const res = await callClone(handler, {
      remoteUrl: 'ext::run-command',
      destinationPath: '/workspace/repository',
    });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Repository URL is invalid' });
  });
});

describe('fs write', () => {
  it('does not rewrite a file when content is unchanged', async () => {
    for (const onDisk of ['same', '\uFEFFsame']) {
      const fsPromises = {
        readFile: vi.fn(async () => Buffer.from(onDisk)),
        mkdir: vi.fn(async () => undefined),
        open: vi.fn(),
        writeFile: vi.fn(async () => undefined),
      };
      const handler = registerWrite(fsPromises);

      const res = await callWrite(handler, { path: '/repo/file.txt', content: 'same' });

      expect(fsPromises.open).not.toHaveBeenCalled();
      expect(fsPromises.writeFile).not.toHaveBeenCalled();
      expect(res.body).toEqual({ success: true, path: '/repo/file.txt' });
    }
  });

  // An unchanged save returns before the encoding check, so a save that differs from
  // the file only by the byte order mark the browser dropped is never refused.
  const utf8WithMark = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Café 5€\n')]);
  const unknownWithMark = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('\xcf\xf0\xe8\xe2\xb3\xf2 \xf1\xe2\xb3\xf2\n', 'latin1')]);
  it.each([
    ['a UTF-8 file with a byte order mark read as windows-1252', utf8WithMark, 'windows-1252'],
    ['a file of unknown encoding that starts with a byte order mark', unknownWithMark, undefined],
  ])('answers an unchanged save without the mark of %s and writes nothing', async (_name, bytes, encoding) => {
    const fsPromises = {
      readFile: vi.fn(async () => bytes),
      mkdir: vi.fn(async () => undefined),
      open: vi.fn(),
      writeFile: vi.fn(async () => undefined),
    };
    const handler = registerWrite(fsPromises);

    const content = bytes.toString('utf8').slice(1);
    const res = await callWrite(handler, { path: '/repo/file.txt', content, encoding });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, path: '/repo/file.txt' });
    expect(fsPromises.open).not.toHaveBeenCalled();
    expect(fsPromises.writeFile).not.toHaveBeenCalled();
  });

  describe('on a real disk', () => {
    let repo;
    let route;
    let createRoute;
    let readRoute;
    const read = async (filePath) => {
      const res = createMockResponse();
      await readRoute({ query: { path: filePath } }, res);
      return res;
    };
    const write = async (filePath, content, encoding) => {
      const res = createMockResponse();
      await route({ body: { path: filePath, content, encoding } }, res);
      return res;
    };
    const create = async (filePath) => {
      const res = createMockResponse();
      await createRoute({ body: { path: filePath } }, res);
      return res;
    };
    const registerRoutes = (app, fsPromises) => {
      registerFsRoutes(app, {
        os: { homedir: () => repo },
        path,
        fsPromises,
        spawn: vi.fn(),
        crypto: { randomUUID: () => 'job-0' },
        normalizeDirectoryPath: (p) => p,
        resolveProjectDirectory: async () => ({ directory: repo }),
        buildAugmentedPath: () => '/usr/bin',
        resolveGitBinaryForSpawn: () => 'git',
        openchamberUserConfigRoot: path.join(repo, '.config'),
      });
    };
    beforeEach(async () => {
      repo = await nativeFs.realpath(await mkdtemp(path.join(tmpdir(), 'oc-fs-write-')));
      const { app, getRoute } = createRouteRegistry();
      registerRoutes(app, nativeFs);
      route = getRoute('POST', '/api/fs/write');
      createRoute = getRoute('POST', '/api/fs/create');
      readRoute = getRoute('GET', '/api/fs/read');
    });
    afterEach(async () => {
      await rm(repo, { recursive: true, force: true });
    });

    const openForSave = async (initial) => {
      const file = path.join(repo, 'note.txt');
      await nativeFs.writeFile(file, initial);
      const readFile = vi.fn(nativeFs.readFile);
      const open = vi.fn(nativeFs.open);
      const app = express();
      app.use(express.json());
      registerRoutes(app, { ...nativeFs, readFile, open });
      const client = request(app);
      const opened = await client.get('/api/fs/read').query({ path: file }).expect(200);
      const encoding = opened.headers['x-file-encoding'];
      expect(encoding).toBe('utf-8');
      const save = () => client.post('/api/fs/write').send({ path: file, content: 'Café 3', encoding });
      return { file, readFile, open, save };
    };

    it.each([
      ['EIO', 500],
      ['EACCES', 403],
    ])('preserves an externally recoded file when the pre-save read fails with %s', async (code, status) => {
      const { file, readFile, open, save } = await openForSave('Café');
      const external = Buffer.from('Café 2', 'latin1');
      await nativeFs.writeFile(file, external);
      const conflict = await save().expect(409);
      expect(conflict.body.reason).toBe('encoding-changed');
      expect(await nativeFs.readFile(file)).toEqual(external);

      readFile.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      const failed = await save();
      expect(failed.status).toBe(status);
      if (code === 'EACCES') expect(failed.body.reason).toBe('os-permission');
      expect(open).not.toHaveBeenCalled();
      expect(await nativeFs.readFile(file)).toEqual(external);

      const retry = await save().expect(409);
      expect(retry.body.reason).toBe('encoding-changed');
      expect(await nativeFs.readFile(file)).toEqual(external);
    });

    it('keeps the UTF-8 byte order mark through a failed read and a successful retry', async () => {
      const original = Buffer.from('\uFEFFCafé');
      const { file, readFile, open, save } = await openForSave(original);
      readFile.mockRejectedValueOnce(Object.assign(new Error('EIO'), { code: 'EIO' }));

      await save().expect(500);
      expect(open).not.toHaveBeenCalled();
      expect(await nativeFs.readFile(file)).toEqual(original);

      await save().expect(200);
      expect(open).toHaveBeenCalledWith(file, 'r+');
      expect(await nativeFs.readFile(file)).toEqual(Buffer.from('\uFEFFCafé 3'));
    });

    // Watchers on the project (watchexec, dev servers) restart on any create or rename in a
    // folder, so a save must change the file itself and nothing else in its folder.
    it('saves into the same file, keeping its identity and mode, with no other entry in the folder', async () => {
      const file = path.join(repo, 'run.sh');
      await nativeFs.writeFile(file, 'echo a long first version\n');
      await nativeFs.chmod(file, 0o755);
      const before = await nativeFs.stat(file);

      for (const content of ['echo short\n', 'echo a longer version than the short one\n']) {
        const res = await write(file, content);
        expect(res.body).toEqual({ success: true, path: file });
        expect(await nativeFs.readFile(file, 'utf8')).toBe(content);
      }

      const after = await nativeFs.stat(file);
      expect(after.ino).toBe(before.ino);
      if (process.platform !== 'win32') expect(after.mode & 0o777).toBe(0o755);
      expect(await nativeFs.readdir(repo)).toEqual(['run.sh']);
    });

    it.skipIf(process.getuid?.() === 0)('refuses to save over a read-only file and leaves it as it was', async () => {
      const file = path.join(repo, 'locked.md');
      await nativeFs.writeFile(file, 'keep');
      await nativeFs.chmod(file, 0o444);

      const res = await write(file, 'changed');

      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({ error: 'Access denied', reason: 'os-permission' });
      expect(await nativeFs.readFile(file, 'utf8')).toBe('keep');
      await nativeFs.chmod(file, 0o644);
    });

    // A file from an older Windows tool keeps its single-byte encoding: an edit
    // to one line leaves every other byte of the file as it was (#7936).
    it.each([
      ['Windows-1252', Buffer.from('Price list\r\nCaf\xe9 au lait 3,50 \x80\r\nCr\xe8me br\xfbl\xe9e 4,00 \x80\r\nUpdated: 2026\r\n', 'latin1'), 'Price list\r\nCafé au lait 3,50 €\r\nCrème brûlée 4,00 €\r\nUpdated: 2026\r\n'],
      ['ISO-8859-1', Buffer.from('Z\xfcrich \xa9 Ma\xf1ana\nl\xednea dos\n', 'latin1'), 'Zürich © Mañana\nlínea dos\n'],
    ])('reads a %s file as its text and saves an edit in the same encoding', async (_name, bytes, text) => {
      const file = path.join(repo, 'legacy.txt');
      await nativeFs.writeFile(file, bytes);

      const opened = await read(file);
      expect(opened.body).toBe(text);
      expect(opened.getHeader('x-file-encoding')).toBe('windows-1252');

      const edited = text.replace(/\n$/, '-12\n');
      expect(await write(file, edited)).toMatchObject({ body: { success: true } });
      expect(await nativeFs.readFile(file)).toEqual(Buffer.concat([bytes.subarray(0, -1), Buffer.from('-12\n')]));
    });

    it('refuses a character the file\'s encoding cannot store and leaves the file as it was', async () => {
      const file = path.join(repo, 'prices.txt');
      const bytes = Buffer.from('Caf\xe9 3,50 \x80\n', 'latin1');
      await nativeFs.writeFile(file, bytes);

      const res = await write(file, 'Café 3,50 € 😀\n');

      expect(res.statusCode).toBe(422);
      expect(res.body).toMatchObject({ reason: 'unencodable', encoding: 'windows-1252', character: '😀' });
      expect(await nativeFs.readFile(file)).toEqual(bytes);
    });

    // Polish in Windows-1250 decodes as Windows-1252 symbols inside words (za¿ó³æ):
    // shown that way it cannot be edited correctly, so it opens read-only.
    it.each([
      ['Polish in Windows-1250', 'Lista zakup\xf3w\nza\xbf\xf3\xb3\xe6 g\xea\x9cl\xb9 ja\x9f\xf1\nmas\xb3o 5 z\xb3\n', 'unknown'],
      ['Spanish and units in Windows-1252', '\xbfQu\xe9 tal? \xa3 5, 2 m\xb2\n', 'windows-1252'],
    ])('reads %s as %s', async (_name, latin1, encoding) => {
      const file = path.join(repo, 'legacy.txt');
      await nativeFs.writeFile(file, Buffer.from(latin1, 'latin1'));

      expect((await read(file)).getHeader('x-file-encoding')).toBe(encoding);
    });

    it('opens a file of unrecognized encoding but refuses to save over it', async () => {
      const file = path.join(repo, 'cyrillic.txt');
      const bytes = Buffer.from('\xcf\xf0\xe8\xe2\xb3\xf2 \xf1\xe2\xb3\xf2\n', 'latin1');
      await nativeFs.writeFile(file, bytes);

      expect((await read(file)).getHeader('x-file-encoding')).toBe('unknown');
      const res = await write(file, 'replaced\n');

      expect(res.statusCode).toBe(422);
      expect(res.body).toMatchObject({ reason: 'unknown-encoding' });
      expect(await nativeFs.readFile(file)).toEqual(bytes);
    });

    it('refuses a save in the encoding the file was read in when the file has another one now', async () => {
      const file = path.join(repo, 'prices.txt');
      const bytes = Buffer.from('Caf\xe9 3,50 \x80\n', 'latin1');
      await nativeFs.writeFile(file, bytes);

      const res = await write(file, 'CafÃ© 3,50 â‚¬ edited\n', 'utf-8');

      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({ reason: 'encoding-changed' });
      expect(await nativeFs.readFile(file)).toEqual(bytes);
    });

    it('saves in the encoding the file was read in when the file on disk is plain ASCII', async () => {
      const file = path.join(repo, 'prices.txt');
      await nativeFs.writeFile(file, 'Cafe 3,50\n');

      expect(await write(file, 'Café 3,50 €\n', 'windows-1252')).toMatchObject({ body: { success: true } });
      expect(await nativeFs.readFile(file)).toEqual(Buffer.from('Caf\xe9 3,50 \x80\n', 'latin1'));
    });

    it('keeps reading and saving UTF-8 files as UTF-8, with their byte order mark', async () => {
      const file = path.join(repo, 'notes.md');
      await nativeFs.writeFile(file, '\uFEFFCafé 5€\n');

      const opened = await read(file);
      expect(opened.body).toBe('\uFEFFCafé 5€\n');
      expect(opened.getHeader('x-file-encoding')).toBe('utf-8');

      await write(file, '\uFEFFCafé 5€ 😀\n');
      expect(await nativeFs.readFile(file, 'utf8')).toBe('\uFEFFCafé 5€ 😀\n');

      // The browser drops the mark when it decodes the read, so the Files editor saves the text without it.
      await write(file, 'Café 5€ 😀 edited\n');
      expect(await nativeFs.readFile(file, 'utf8')).toBe('\uFEFFCafé 5€ 😀 edited\n');
    });

    it.each([
      ['a UTF-8 file with a byte order mark read as windows-1252', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Café 5€\n')]), 'windows-1252', 409, 'encoding-changed'],
      ['a file of unknown encoding that starts with a byte order mark', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('\xcf\xf0\xe8\xe2\xb3\xf2 \xf1\xe2\xb3\xf2\n', 'latin1')]), undefined, 422, 'unknown-encoding'],
    ])('refuses an edited save without the mark of %s and leaves its bytes', async (_name, bytes, encoding, status, reason) => {
      const file = path.join(repo, 'marked.txt');
      await nativeFs.writeFile(file, bytes);

      const res = await write(file, `${bytes.toString('utf8').slice(1)}edited\n`, encoding);

      expect(res.statusCode).toBe(status);
      expect(res.body).toMatchObject({ reason });
      expect(await nativeFs.readFile(file)).toEqual(bytes);
    });

    it('creates a missing file and its folders', async () => {
      const file = path.join(repo, 'docs', 'new.md');
      const res = await write(file, 'hello');

      expect(res.body).toEqual({ success: true, path: file });
      expect(await nativeFs.readFile(file, 'utf8')).toBe('hello');
    });

    // New File must never empty a file whose name is taken; only the editor's save writes over one.
    it('creates a new file only under a free name, and a save still updates it', async () => {
      const existing = path.join(repo, '.env');
      await nativeFs.writeFile(existing, 'TOKEN=keep\n');
      await nativeFs.mkdir(path.join(repo, 'lib'));
      const fresh = path.join(repo, 'src', 'deep', 'new.ts');

      for (const taken of [existing, path.join(repo, 'lib')]) {
        const refused = await create(taken);
        expect(refused.statusCode).toBe(409);
        expect(refused.body).toEqual({ error: 'File already exists', reason: 'already-exists' });
      }
      expect(await nativeFs.readFile(existing, 'utf8')).toBe('TOKEN=keep\n');

      expect((await create(fresh)).body).toEqual({ success: true, path: fresh });
      expect(await nativeFs.readFile(fresh, 'utf8')).toBe('');

      expect((await write(existing, 'TOKEN=new\n')).body).toEqual({ success: true, path: existing });
      expect(await nativeFs.readFile(existing, 'utf8')).toBe('TOKEN=new\n');
    });

    it.skipIf(process.platform === 'win32')('treats a link at the new name as taken, whatever it points to', async () => {
      const outside = await nativeFs.realpath(await mkdtemp(path.join(tmpdir(), 'oc-fs-outside-')));
      try {
        const outsideFile = path.join(outside, 'secret.txt');
        await nativeFs.writeFile(outsideFile, 'keep');
        const links = {
          'out.txt': outsideFile,
          'gone.txt': path.join(outside, 'missing.txt'),
          'self.txt': path.join(repo, 'self.txt'),
        };
        for (const [name, target] of Object.entries(links)) {
          await nativeFs.symlink(target, path.join(repo, name));
        }

        for (const [name, target] of Object.entries(links)) {
          const refused = await create(path.join(repo, name));
          expect(refused.statusCode).toBe(409);
          expect(await nativeFs.readlink(path.join(repo, name))).toBe(target);
        }
        expect(await nativeFs.readdir(outside)).toEqual(['secret.txt']);
        expect(await nativeFs.readFile(outsideFile, 'utf8')).toBe('keep');
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });

    it.skipIf(process.platform === 'win32')('writes through an existing symlink and keeps the link', async () => {
      const target = path.join(repo, 'target.txt');
      const link = path.join(repo, 'link.txt');
      await nativeFs.writeFile(target, 'old');
      await nativeFs.symlink(target, link);

      const res = await write(link, 'new');

      expect(res.body).toEqual({ success: true, path: link });
      expect((await nativeFs.lstat(link)).isSymbolicLink()).toBe(true);
      expect(await nativeFs.readFile(target, 'utf8')).toBe('new');
      expect((await nativeFs.readdir(repo)).sort()).toEqual(['link.txt', 'target.txt']);
    });

    it.skipIf(process.platform === 'win32')('refuses a dangling link and creates nothing at its target', async () => {
      const outside = await nativeFs.realpath(await mkdtemp(path.join(tmpdir(), 'oc-fs-outside-')));
      try {
        const link = path.join(repo, 'link.txt');
        await nativeFs.symlink(path.join(outside, 'escaped.txt'), link);

        const res = await write(link, 'escaped');

        expect(res.statusCode).toBe(403);
        expect(await nativeFs.readdir(outside)).toEqual([]);
        expect((await nativeFs.lstat(link)).isSymbolicLink()).toBe(true);
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });

    it('keeps a save that returns the file to what is on disk while another save is pending', async () => {
      const file = path.join(repo, 'notes.md');
      await nativeFs.writeFile(file, 'original');

      const [changed, undone] = await Promise.all([write(file, 'changed'.repeat(5000)), write(file, 'original')]);

      expect([changed.statusCode, undone.statusCode]).toEqual([200, 200]);
      expect(await nativeFs.readFile(file, 'utf8')).toBe('original');
    });

    it('checks the path of a save only after the earlier save of that path has answered', async () => {
      const file = path.join(repo, 'notes.md');
      await nativeFs.writeFile(file, 'original');
      const events = [];
      const { app, getRoute } = createRouteRegistry();
      registerFsRoutes(app, {
        os: { homedir: () => repo },
        path,
        fsPromises: nativeFs,
        spawn: vi.fn(),
        crypto: { randomUUID: () => 'job-0' },
        normalizeDirectoryPath: (p) => p,
        resolveProjectDirectory: async () => {
          events.push('check');
          return { directory: repo };
        },
        buildAugmentedPath: () => '/usr/bin',
        resolveGitBinaryForSpawn: () => 'git',
        openchamberUserConfigRoot: path.join(repo, '.config'),
      });
      const save = getRoute('POST', '/api/fs/write');
      const send = async (content) => {
        const res = createMockResponse();
        const json = res.json.bind(res);
        res.json = (payload) => {
          events.push(`answer ${content}`);
          return json(payload);
        };
        await save({ body: { path: file, content } }, res);
        return res;
      };

      const [first, second] = await Promise.all([send('first'), send('second')]);

      expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
      expect(events).toEqual(['check', 'answer first', 'check', 'answer second']);
      expect(await nativeFs.readFile(file, 'utf8')).toBe('second');
    });

    it('keeps a file whole when several saves arrive at once', async () => {
      const file = path.join(repo, 'notes.md');
      await nativeFs.writeFile(file, 'start');
      const versions = Array.from({ length: 20 }, (_, i) => `v${i}-`.repeat(i % 2 ? 4000 : 3));

      const results = await Promise.all(versions.map((content) => write(file, content)));

      expect(results.every((res) => res.statusCode === 200)).toBe(true);
      const saved = await nativeFs.readFile(file, 'utf8');
      expect(versions.includes(saved), `saved ${saved.length} chars: ${JSON.stringify(saved.slice(-20))}`).toBe(true);
    });
  });

  it('rejects existing symlinks that resolve outside the workspace', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => {
        if (targetPath === '/repo/link.txt') return '/outside/target.txt';
        return targetPath;
      }),
      readFile: vi.fn(async () => Buffer.from('old')),
      mkdir: vi.fn(async () => undefined),
      writeFile: vi.fn(async () => undefined),
      open: vi.fn(async () => { throw new Error('must not open'); }),
    };
    const handler = registerWrite(fsPromises);

    const res = await callWrite(handler, { path: '/repo/link.txt', content: 'new' });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Access denied' });
    expect(fsPromises.writeFile).not.toHaveBeenCalled();
    expect(fsPromises.open).not.toHaveBeenCalled();
  });
});

describe('fs write, delete, rename and mkdir stay inside the workspace through a directory link', () => {
  const registerReal = (workspace, normalizeDirectoryPath = (p) => p) => {
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => workspace },
      path,
      fsPromises: nativeFs,
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath,
      resolveProjectDirectory: async () => ({ directory: workspace }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: path.join(workspace, '.config'),
    });
    return getRoute;
  };

  let root;
  let workspace;
  let outside;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'oc-fs-link-'));
    workspace = path.join(root, 'workspace');
    outside = path.join(root, 'outside');
    await mkdir(workspace, { recursive: true });
    await mkdir(outside, { recursive: true });
    await nativeFs.writeFile(path.join(outside, 'keep.txt'), 'outside');
    // A junction needs no elevated rights on Windows; the escape is identical.
    await nativeFs.symlink(outside, path.join(workspace, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('refuses to rename a file onto another hard link of it instead of reporting a move that did not happen', async () => {
    const getRoute = registerReal(workspace);
    const [from, to] = ['a.txt', 'b.txt'].map((name) => path.join(workspace, name));
    await nativeFs.writeFile(from, 'x');
    await nativeFs.link(from, to);
    const response = createMockResponse();
    await getRoute('POST', '/api/fs/rename')({ body: { oldPath: from, newPath: to } }, response);
    expect(response.statusCode).toBe(409);
    expect(await nativeFs.readdir(workspace)).toEqual(expect.arrayContaining(['a.txt', 'b.txt']));
  });

  it('writes and deletes the file whose name ends in a space, not its neighbour', async () => {
    const getRoute = registerReal(workspace, (value) => value.trim());
    const plain = path.join(workspace, 'notes.md');
    const spaced = `${plain} `;
    await nativeFs.writeFile(plain, 'plain');
    await nativeFs.writeFile(spaced, 'spaced');

    const written = createMockResponse();
    await getRoute('POST', '/api/fs/write')({ body: { path: spaced, content: 'edited' } }, written);
    expect(written.statusCode).toBe(200);
    expect([await nativeFs.readFile(plain, 'utf8'), await nativeFs.readFile(spaced, 'utf8')]).toEqual(['plain', 'edited']);

    const deleted = createMockResponse();
    await getRoute('POST', '/api/fs/delete')({ body: { path: spaced } }, deleted);
    expect(deleted.statusCode).toBe(200);
    expect(await nativeFs.readdir(workspace)).toContain('notes.md');
    expect(await nativeFs.readdir(workspace)).not.toContain('notes.md ');
  });

  it('refuses a write whose parent leaves the workspace through a link', async () => {
    const getRoute = registerReal(workspace);
    const res = createMockResponse();
    await getRoute('POST', '/api/fs/write')({
      body: { path: path.join(workspace, 'link', 'created.txt'), content: 'escaped' },
    }, res);

    expect(res.statusCode).toBe(403);
    await expect(nativeFs.readFile(path.join(outside, 'created.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('refuses a delete whose parent leaves the workspace through a link', async () => {
    const getRoute = registerReal(workspace);
    const res = createMockResponse();
    await getRoute('POST', '/api/fs/delete')({
      body: { path: path.join(workspace, 'link', 'keep.txt') },
    }, res);

    expect(res.statusCode).toBe(403);
    expect(await nativeFs.readFile(path.join(outside, 'keep.txt'), 'utf8')).toBe('outside');
  });

  it('refuses a rename whose source leaves the workspace through a link', async () => {
    const getRoute = registerReal(workspace);
    const res = createMockResponse();
    await getRoute('POST', '/api/fs/rename')({
      body: {
        oldPath: path.join(workspace, 'link', 'keep.txt'),
        newPath: path.join(workspace, 'moved.txt'),
      },
    }, res);

    expect(res.statusCode).toBe(403);
    expect(await nativeFs.readFile(path.join(outside, 'keep.txt'), 'utf8')).toBe('outside');
    await expect(nativeFs.lstat(path.join(workspace, 'moved.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('refuses a rename whose destination leaves the workspace through a link', async () => {
    const getRoute = registerReal(workspace);
    await nativeFs.writeFile(path.join(workspace, 'inside.txt'), 'inside');
    const res = createMockResponse();
    await getRoute('POST', '/api/fs/rename')({
      body: {
        oldPath: path.join(workspace, 'inside.txt'),
        newPath: path.join(workspace, 'link', 'moved.txt'),
      },
    }, res);

    expect(res.statusCode).toBe(403);
    expect(await nativeFs.readFile(path.join(workspace, 'inside.txt'), 'utf8')).toBe('inside');
    await expect(nativeFs.lstat(path.join(outside, 'moved.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('refuses a mkdir whose parent leaves the workspace through a link', async () => {
    const getRoute = registerReal(workspace);
    const res = createMockResponse();
    await getRoute('POST', '/api/fs/mkdir')({
      body: { path: path.join(workspace, 'link', 'newdir') },
    }, res);

    expect(res.statusCode).toBe(403);
    await expect(nativeFs.lstat(path.join(outside, 'newdir'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('creates inside a link to a workspace folder whose name starts with two dots', async () => {
    const getRoute = registerReal(workspace);
    await mkdir(path.join(workspace, '..notes'));
    await nativeFs.symlink(path.join(workspace, '..notes'), path.join(workspace, 'notes'), process.platform === 'win32' ? 'junction' : 'dir');

    const writeRes = createMockResponse();
    await getRoute('POST', '/api/fs/write')({ body: { path: path.join(workspace, 'notes', 'a.txt'), content: 'note' } }, writeRes);
    expect(writeRes.statusCode).toBe(200);
    expect(await nativeFs.readFile(path.join(workspace, '..notes', 'a.txt'), 'utf8')).toBe('note');

    const mkdirRes = createMockResponse();
    await getRoute('POST', '/api/fs/mkdir')({ body: { path: path.join(workspace, 'notes', 'sub') } }, mkdirRes);
    expect(mkdirRes.statusCode).toBe(200);
    expect((await nativeFs.stat(path.join(workspace, '..notes', 'sub'))).isDirectory()).toBe(true);
  });

  it('accepts mkdir of the workspace root when the root is reached through a link', async () => {
    const alias = path.join(root, 'alias');
    await nativeFs.symlink(workspace, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const getRoute = registerReal(alias);
    const res = createMockResponse();
    await getRoute('POST', '/api/fs/mkdir')({ body: { path: alias } }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.path).toBe(alias);
  });

  it('still writes a nested file, deletes it, and removes only a symlink leaf', async () => {
    const getRoute = registerReal(workspace);
    const nested = path.join(workspace, 'src', 'deep', 'file.txt');

    const writeRes = createMockResponse();
    await getRoute('POST', '/api/fs/write')({ body: { path: nested, content: 'inside' } }, writeRes);
    expect(writeRes.statusCode).toBe(200);
    expect(await nativeFs.readFile(nested, 'utf8')).toBe('inside');

    const deleteRes = createMockResponse();
    await getRoute('POST', '/api/fs/delete')({ body: { path: nested } }, deleteRes);
    expect(deleteRes.statusCode).toBe(200);

    const leafLink = path.join(workspace, 'linked-folder');
    await nativeFs.symlink(outside, leafLink, process.platform === 'win32' ? 'junction' : 'dir');
    const linkRes = createMockResponse();
    await getRoute('POST', '/api/fs/delete')({ body: { path: leafLink } }, linkRes);
    expect(linkRes.statusCode).toBe(200);
    await expect(nativeFs.lstat(leafLink)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await nativeFs.readFile(path.join(outside, 'keep.txt'), 'utf8')).toBe('outside');
  });
});

describe('fs rename', () => {
  const registerRename = (fsPromises) => {
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: async (targetPath) => targetPath,
        ...fsPromises,
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: '/repo' }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    return getRoute('POST', '/api/fs/rename');
  };
  const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' });

  it('renames when the destination is free', async () => {
    const fsPromises = {
      lstat: vi.fn(async (targetPath) => {
        if (targetPath === '/repo/a.txt') return { dev: 1, ino: 10 };
        throw missing();
      }),
      rename: vi.fn(async () => undefined),
    };
    const res = createMockResponse();
    await registerRename(fsPromises)({ body: { oldPath: '/repo/a.txt', newPath: '/repo/b.txt' } }, res);

    expect(res.body).toEqual({ success: true, path: '/repo/b.txt' });
    expect(fsPromises.rename).toHaveBeenCalledWith('/repo/a.txt', '/repo/b.txt');
  });

  it('returns a conflict instead of replacing an existing destination', async () => {
    const fsPromises = {
      lstat: vi.fn(async (targetPath) => (targetPath === '/repo/a.txt' ? { dev: 1, ino: 10 } : { dev: 1, ino: 20 })),
      rename: vi.fn(async () => undefined),
    };
    const res = createMockResponse();
    await registerRename(fsPromises)({ body: { oldPath: '/repo/a.txt', newPath: '/repo/b.txt' } }, res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'Destination path already exists', reason: 'already-exists' });
    expect(fsPromises.rename).not.toHaveBeenCalled();
  });

  it('allows a case-only rename that resolves to the source itself', async () => {
    const fsPromises = {
      lstat: vi.fn(async () => ({ dev: 1, ino: 10 })),
      rename: vi.fn(async () => undefined),
    };
    const res = createMockResponse();
    await registerRename(fsPromises)({ body: { oldPath: '/repo/Readme.md', newPath: '/repo/README.md' } }, res);

    expect(res.body).toEqual({ success: true, path: '/repo/README.md' });
    expect(fsPromises.rename).toHaveBeenCalledWith('/repo/Readme.md', '/repo/README.md');
  });

  it('reports a missing source as not found', async () => {
    const fsPromises = {
      lstat: vi.fn(async () => { throw missing(); }),
      rename: vi.fn(async () => undefined),
    };
    const res = createMockResponse();
    await registerRename(fsPromises)({ body: { oldPath: '/repo/a.txt', newPath: '/repo/b.txt' } }, res);

    expect(res.statusCode).toBe(404);
    expect(res.body.reason).toBe('not-found');
    expect(fsPromises.rename).not.toHaveBeenCalled();
  });
});

describe('fs upload', () => {
  it('streams a binary file to temp storage before committing it without overwrite', async () => {
    const write = vi.fn(async (_buffer, _offset, length) => ({ bytesWritten: length }));
    const close = vi.fn(async () => undefined);
    const fsPromises = {
      open: vi.fn(async () => ({ write, close })),
      link: vi.fn(async () => undefined),
      rename: vi.fn(async () => undefined),
      unlink: vi.fn(async () => undefined),
    };
    const handler = registerUpload(fsPromises);

    const body = Buffer.from([0, 1, 2, 255]);
    const res = await callUpload(handler, {
      body,
      chunks: [body.subarray(0, 2), body.subarray(2)],
    });

    expect(res.body).toEqual({ success: true, path: '/repo/file.bin' });
    const tmp = fsPromises.open.mock.calls[0][0];
    expect(tmp).toMatch(/^\/repo\/file\.bin\.upload-/);
    expect(fsPromises.open).toHaveBeenCalledWith(tmp, 'wx');
    expect(write).toHaveBeenNthCalledWith(1, Buffer.from([0, 1]), 0, 2, null);
    expect(write).toHaveBeenNthCalledWith(2, Buffer.from([2, 255]), 0, 2, null);
    expect(close).toHaveBeenCalledTimes(1);
    expect(fsPromises.link).toHaveBeenCalledWith(tmp, '/repo/file.bin');
    expect(fsPromises.unlink).toHaveBeenCalledWith(tmp);
    expect(fsPromises.rename).not.toHaveBeenCalled();
  });

  it('returns a conflict instead of silently replacing an existing file', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isDirectory: () => false })),
      open: vi.fn(async () => ({ write: vi.fn(), close: vi.fn() })),
    };
    const handler = registerUpload(fsPromises);

    const res = await callUpload(handler);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'File already exists', reason: 'already-exists' });
    expect(fsPromises.open).not.toHaveBeenCalled();
  });

  it('atomically replaces a file only when overwrite is explicit', async () => {
    const write = vi.fn(async (_buffer, _offset, length) => ({ bytesWritten: length }));
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isDirectory: () => false })),
      open: vi.fn(async () => ({ write, close: vi.fn(async () => undefined) })),
      rename: vi.fn(async () => undefined),
      unlink: vi.fn(async () => undefined),
    };
    const handler = registerUpload(fsPromises);

    const res = await callUpload(handler, { overwrite: true });

    expect(res.body).toEqual({ success: true, path: '/repo/file.bin' });
    const tmp = fsPromises.open.mock.calls[0][0];
    expect(tmp).toMatch(/^\/repo\/file\.bin\.upload-/);
    expect(write).toHaveBeenCalledWith(Buffer.from('upload'), 0, 6, null);
    expect(fsPromises.rename).toHaveBeenCalledWith(tmp, '/repo/file.bin');
  });

  it('rejects an existing directory before reading the upload body', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isDirectory: () => true })),
      open: vi.fn(async () => ({ write: vi.fn(), close: vi.fn() })),
    };
    const handler = registerUpload(fsPromises);

    const res = await callUpload(handler);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Specified path is a directory' });
    expect(fsPromises.open).not.toHaveBeenCalled();
  });

  it('rejects a destination parent that resolves outside the workspace', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath === '/repo/link' ? '/outside' : targetPath),
      open: vi.fn(async () => ({ write: vi.fn(), close: vi.fn() })),
    };
    const handler = registerUpload(fsPromises);

    const res = await callUpload(handler, { path: '/repo/link/file.bin' });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Access denied', reason: 'outside-workspace' });
    expect(fsPromises.open).not.toHaveBeenCalled();
  });

  it('rejects an existing target that resolves outside the workspace', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath === '/repo/file.bin' ? '/outside/file.bin' : targetPath),
      open: vi.fn(async () => ({ write: vi.fn(), close: vi.fn() })),
    };
    const handler = registerUpload(fsPromises);

    const res = await callUpload(handler);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Access denied', reason: 'outside-workspace' });
    expect(fsPromises.open).not.toHaveBeenCalled();
  });

  it('cleans up a partial temp file when the configured streaming limit is exceeded', async () => {
    const previous = process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES;
    process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES = '5';
    const write = vi.fn(async (_buffer, _offset, length) => ({ bytesWritten: length }));
    const fsPromises = {
      open: vi.fn(async () => ({ write, close: vi.fn(async () => undefined) })),
      link: vi.fn(async () => undefined),
      unlink: vi.fn(async () => undefined),
    };
    try {
      const handler = registerUpload(fsPromises);
      const res = await callUpload(handler, {
        body: Buffer.from('123456'),
        chunks: [Buffer.from('123'), Buffer.from('456')],
        includeContentLength: false,
      });

      expect(res.statusCode).toBe(413);
      expect(res.body).toEqual({
        error: 'File exceeds maximum size of 5 bytes',
        reason: 'too-large',
        maxBytes: 5,
      });
      expect(write).toHaveBeenCalledWith(Buffer.from('123'), 0, 3, null);
      expect(fsPromises.link).not.toHaveBeenCalled();
      expect(fsPromises.unlink).toHaveBeenCalledWith(expect.stringMatching(/^\/repo\/file\.bin\.upload-/));
    } finally {
      if (previous === undefined) delete process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES;
      else process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES = previous;
    }
  });

  it('rejects a declared oversized upload before opening a temp file', async () => {
    const previous = process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES;
    process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES = '5';
    const fsPromises = {
      open: vi.fn(async () => ({ write: vi.fn(), close: vi.fn() })),
    };
    try {
      const handler = registerUpload(fsPromises);
      const res = await callUpload(handler, { body: Buffer.from('123456') });

      expect(res.statusCode).toBe(413);
      expect(res.body).toEqual({
        error: 'File exceeds maximum size of 5 bytes',
        reason: 'too-large',
        maxBytes: 5,
      });
      expect(fsPromises.open).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES;
      else process.env.OPENCHAMBER_FS_UPLOAD_MAX_BYTES = previous;
    }
  });

  it('keeps the existing file when a target appears before the atomic commit', async () => {
    const error = Object.assign(new Error('exists'), { code: 'EEXIST' });
    const fsPromises = {
      open: vi.fn(async () => ({
        write: vi.fn(async (_buffer, _offset, length) => ({ bytesWritten: length })),
        close: vi.fn(async () => undefined),
      })),
      link: vi.fn(async () => { throw error; }),
      unlink: vi.fn(async () => undefined),
    };
    const handler = registerUpload(fsPromises);

    const res = await callUpload(handler);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'File already exists', reason: 'already-exists' });
    expect(fsPromises.unlink).toHaveBeenCalledWith(expect.stringMatching(/^\/repo\/file\.bin\.upload-/));
  });
});

describe('fs rename on a real disk', () => {
  let repo;
  let rename;
  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'oc-fs-rename-'));
    await mkdir(path.join(repo, 'src', 'nested'), { recursive: true });
    await mkdir(path.join(repo, 'lib'), { recursive: true });
    await nativeFs.writeFile(path.join(repo, 'src', 'a.ts'), 'source');
    await nativeFs.writeFile(path.join(repo, 'lib', 'a.ts'), 'keep me');

    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path,
      fsPromises: nativeFs,
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: repo }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    const route = getRoute('POST', '/api/fs/rename');
    rename = async (oldPath, newPath) => {
      const res = createMockResponse();
      await route({ body: { oldPath: path.join(repo, oldPath), newPath: path.join(repo, newPath) } }, res);
      return res;
    };
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it('moves a file into another folder', async () => {
    const res = await rename('src/a.ts', 'src/nested/a.ts');

    expect(res.body).toEqual({ success: true, path: path.join(repo, 'src/nested/a.ts') });
    expect(await nativeFs.readFile(path.join(repo, 'src/nested/a.ts'), 'utf8')).toBe('source');
    await expect(nativeFs.access(path.join(repo, 'src/a.ts'))).rejects.toThrow();
  });

  it('refuses to replace an existing file and leaves both files untouched', async () => {
    const res = await rename('src/a.ts', 'lib/a.ts');

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'Destination path already exists', reason: 'already-exists' });
    expect(await nativeFs.readFile(path.join(repo, 'lib/a.ts'), 'utf8')).toBe('keep me');
    expect(await nativeFs.readFile(path.join(repo, 'src/a.ts'), 'utf8')).toBe('source');
  });

  it('refuses to replace an existing empty folder', async () => {
    await mkdir(path.join(repo, 'lib', 'nested'));

    const res = await rename('src/nested', 'lib/nested');

    expect(res.statusCode).toBe(409);
    expect(res.body.reason).toBe('already-exists');
    expect((await nativeFs.stat(path.join(repo, 'src/nested'))).isDirectory()).toBe(true);
  });

  it('refuses to move a folder into its own subfolder', async () => {
    const res = await rename('src', 'src/nested/src');

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Cannot move a folder into itself' });
    expect(await nativeFs.readFile(path.join(repo, 'src/a.ts'), 'utf8')).toBe('source');
  });
});

describe('fs read', () => {
  it('preserves edge-space filenames through read normalization', async () => {
    for (const filePath of ['/repo/  report.md', '/repo/report.md  ']) {
      for (const allowOutsideWorkspace of [undefined, 'true']) {
        const { app, getRoute } = createRouteRegistry();
        const readFile = vi.fn(async () => Buffer.from('edge-space file'));
        const open = openBytes(Buffer.from('edge-space file'));
        registerFsRoutes(app, {
          os: { homedir: () => '/home/user' },
          path: path.posix,
          fsPromises: {
            realpath: async (targetPath) => targetPath,
            stat: async () => ({ isFile: () => true, size: 15 }),
            readFile,
            open,
          },
          normalizeDirectoryPath: (value) => value.trim(),
          resolveProjectDirectory: async () => ({ directory: '/repo' }),
          openchamberUserConfigRoot: '/home/user/.config',
        });
        const res = createMockResponse();
        await getRoute('GET', '/api/fs/read')({ query: { path: filePath, allowOutsideWorkspace } }, res);
        expect(res.statusCode).toBe(200);
        expect(readFile).toHaveBeenCalledWith(filePath);
        const statRes = createMockResponse();
        await getRoute('GET', '/api/fs/stat')({ query: { path: filePath, allowOutsideWorkspace } }, statRes);
        expect(statRes.body.path).toBe(filePath);
        const rawRes = await callRaw(getRoute('GET', '/api/fs/raw'), { path: filePath, allowOutsideWorkspace });
        expect(rawRes.statusCode).toBe(200);
        expect(open).toHaveBeenCalledWith(filePath, 'r');
      }
    }
  });

  it('reads workspace files through symlinks that resolve outside the workspace', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => {
        if (targetPath === '/repo/link.txt') return '/shared/target.txt';
        return targetPath;
      }),
      stat: vi.fn(async () => ({ isFile: () => true, size: 6 })),
      readFile: vi.fn(async () => Buffer.from('shared')),
    };
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, { path: '/repo/link.txt' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('shared');
    expect(fsPromises.readFile).toHaveBeenCalledWith('/shared/target.txt');
  });

  it('reads outside workspace files without a grant', async () => {
    const fsPromises = {
      stat: vi.fn(async () => ({ isFile: () => true, size: 3 })),
      readFile: vi.fn(async () => Buffer.from('secret')),
    };
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, { path: '/etc/passwd', allowOutsideWorkspace: 'true' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('secret');
    expect(fsPromises.readFile).toHaveBeenCalledWith('/etc/passwd');
  });

  it('allows outside workspace reads with an exact-path grant', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isFile: () => true, size: 6 })),
      readFile: vi.fn(async () => Buffer.from('secret')),
    };
    const grant = await mintOutsideFileGrant('/outside/plan.txt', {
      fsPromises,
      crypto: { randomUUID: () => 'grant-read' },
    });
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, {
      path: '/outside/plan.txt',
      allowOutsideWorkspace: 'true',
      outsideFileGrant: grant.outsideFileGrant,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('secret');
  });

  it('ignores legacy grants when reading another outside file', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isFile: () => true, size: 6 })),
      readFile: vi.fn(async () => Buffer.from('secret')),
    };
    const grant = await mintOutsideFileGrant('/outside/a.txt', {
      fsPromises,
      crypto: { randomUUID: () => 'grant-mismatch' },
    });
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, {
      path: '/outside/b.txt',
      allowOutsideWorkspace: 'true',
      outsideFileGrant: grant.outsideFileGrant,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('secret');
    expect(fsPromises.readFile).toHaveBeenCalledWith('/outside/b.txt');
  });

  it('reads outside raw files without a grant and sets no-referrer', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isFile: () => true, size: 6 })),
      open: openBytes(Buffer.from('secret')),
    };
    const handler = registerRaw(fsPromises);

    const res = await callRaw(handler, {
      path: '/outside/image.png',
      allowOutsideWorkspace: 'true',
    });

    expect(res.statusCode).toBe(200);
    expect(res.res.getHeader('referrer-policy')).toBe('no-referrer');
  });

  it('stats outside files without a grant', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      path: path.posix,
      os: { homedir: () => '/home/user' },
      fsPromises: {
        realpath: async (targetPath) => targetPath,
        stat: async () => ({ isFile: () => true, size: 100, mtimeMs: 123 }),
      },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: '/repo' }),
      openchamberUserConfigRoot: '/home/user/.config',
    });
    const res = await callRead(getRoute('GET', '/api/fs/stat'), { path: '/tmp/plan.txt', allowOutsideWorkspace: 'true' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ path: '/tmp/plan.txt', isFile: true, size: 100, mtimeMs: 123 });
  });

  it.each(['realpath', 'stat'].flatMap((operation) =>
    ['ENOENT', 'ENOTDIR', 'EINVAL', 'ENAMETOOLONG'].map((code) => [operation, code])
  ))('returns an optional missing result for %s %s without logging', async (operation, code) => {
    const error = Object.assign(new Error(code), { code });
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const res = await callRead(registerStat({ [operation]: async () => { throw error; } }), {
        path: '/repo/app.asar',
        optional: 'true',
      });

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ path: '/repo/app.asar', exists: false });
      expect(logError).not.toHaveBeenCalled();
    } finally {
      logError.mockRestore();
    }
  });

  it('logs and returns 500 for non-optional non-ENOENT filesystem errors', async () => {
    const error = Object.assign(new Error('Invalid package'), { code: 'EINVAL' });
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const res = await callRead(registerStat({ realpath: async () => { throw error; } }), {
        path: '/repo/app.asar',
      });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Invalid package' });
      expect(logError).toHaveBeenCalledWith('Failed to stat file:', error);
    } finally {
      logError.mockRestore();
    }
  });

  it.each(['EACCES', 'EPERM'])('keeps %s denied when the stat is optional', async (code) => {
    const error = Object.assign(new Error('denied'), { code });

    const res = await callRead(registerStat({ realpath: async () => { throw error; } }), {
      path: '/repo/protected.asar',
      optional: 'true',
    });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Access to file denied', reason: 'os-permission' });
  });

  it.each(['realpath', 'stat', 'workspace'].flatMap((operation) =>
    ['EIO', 'EMFILE', undefined].map((code) => [operation, code])
  ).concat([['workspace', 'EINVAL']]))('logs and returns 500 for optional %s failure %s', async (operation, code) => {
    const error = Object.assign(new Error('Unexpected failure'), { code });
    const fail = async () => { throw error; };
    const handler = operation === 'workspace'
      ? registerStat({}, fail)
      : registerStat({ [operation]: fail });
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const res = await callRead(handler, { path: '/repo/app.asar', optional: 'true' });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Unexpected failure' });
      expect(logError).toHaveBeenCalledWith('Failed to stat file:', error);
    } finally {
      logError.mockRestore();
    }
  });

  it.each([
    ['ENOENT', 404, { error: 'File not found' }],
    ['EACCES', 403, { error: 'Access to file denied', reason: 'os-permission' }],
  ])('reports %s for outside files instead of requiring a grant', async (code, status, body) => {
    const handler = registerRead({
      realpath: async () => { throw Object.assign(new Error(code), { code }); },
    });
    const res = await callRead(handler, { path: '/tmp/plan.txt', allowOutsideWorkspace: 'true' });
    expect(res.statusCode).toBe(status);
    expect(res.body).toEqual(body);
  });

  it('rejects outside workspace mkdir without a trusted directory grant', async () => {
    const fsPromises = {
      mkdir: vi.fn(async () => undefined),
    };
    const handler = registerMkdir(fsPromises);

    const res = await callMkdir(handler, { path: '/tmp/staging', allowOutsideWorkspace: true });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Outside workspace directory creation requires a grant' });
    expect(fsPromises.mkdir).not.toHaveBeenCalled();
  });

  it('logs when empty-read retries are exhausted after non-empty stat', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fsPromises = {
      stat: vi.fn(async () => ({ isFile: () => true, size: 3 })),
      readFile: vi.fn(async () => Buffer.from('')),
    };
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, { path: '/repo/file.txt' });

    expect(res.body).toBe('');
    expect(fsPromises.readFile).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Read retry exhausted for /repo/file.txt'));
    warn.mockRestore();
  });

  it('reads files inside the workspace whose canonical path escapes through a symlinked directory', async () => {
    // ~/test_folder -> /outside/shared: the requested path is lexically inside
    // the workspace, the realpath is not. The read must follow the symlink
    // instead of rejecting it as an outside path.
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => {
        if (targetPath === '/repo/link/file.txt') return '/outside/shared/file.txt';
        return targetPath;
      }),
      stat: vi.fn(async () => ({ isFile: () => true, size: 5 })),
      readFile: vi.fn(async () => Buffer.from('hello')),
    };
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, { path: '/repo/link/file.txt' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('hello');
    expect(fsPromises.readFile).toHaveBeenCalledWith('/outside/shared/file.txt');
  });

  it('rejects reads of canonical paths outside the workspace that no workspace symlink reaches', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fsPromises = {
      stat: vi.fn(async () => ({ isFile: () => true, size: 6 })),
      readFile: vi.fn(async () => Buffer.from('secret')),
    };
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, { path: '/outside/shared/file.txt' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Path is outside of active workspace' });
    expect(fsPromises.readFile).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('reads files under a symlinked project root addressed via the client-sent lexical directory', async () => {
    // /home/user/proj -> /real/proj: the validated base is canonical but the
    // client (and the file tree) address files under the lexical root.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => {
        if (targetPath === '/home/user/proj') return '/real/proj';
        if (targetPath === '/home/user/proj/file.txt') return '/real/proj/file.txt';
        return targetPath;
      }),
      stat: vi.fn(async () => ({ isFile: () => true, size: 4 })),
      readFile: vi.fn(async () => Buffer.from('data')),
    };
    const handler = registerRead(fsPromises, async () => ({
      directory: '/real/proj',
      requestedDirectory: '/home/user/proj',
    }));
    const res = createMockResponse();

    await handler({
      query: { path: '/home/user/proj/file.txt' },
      get: (name) => (name === 'x-opencode-directory' ? '/home/user/proj' : undefined),
    }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('data');
    expect(fsPromises.readFile).toHaveBeenCalledWith('/real/proj/file.txt');
    warn.mockRestore();
  });

  it('rejects path traversal that escapes the workspace even when it passes through a symlinked directory', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => {
        if (targetPath === '/repo/link') return '/outside/shared';
        return targetPath;
      }),
      stat: vi.fn(async () => ({ isFile: () => true, size: 6 })),
      readFile: vi.fn(async () => Buffer.from('secret')),
    };
    const handler = registerRead(fsPromises);

    const res = await callRead(handler, { path: '/repo/sub/../../etc/passwd' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Path is outside of active workspace' });
    expect(fsPromises.readFile).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
describe('fs reveal', () => {
  it('advertises the Linux file manager only when the server has a display and a launcher', async () => {
    const binDir = await mkdtemp(path.join(tmpdir(), 'openchamber-file-manager-'));
    const handler = registerReveal({ platform: 'linux', method: 'GET' });
    const capability = async () => {
      const res = createMockResponse();
      await handler({}, res);
      return res.body;
    };
    try {
      vi.stubEnv('PATH', binDir);
      vi.stubEnv('DISPLAY', ':99');
      expect(await capability()).toEqual({ fileManager: null });
      await writeFile(path.join(binDir, 'xdg-open'), '#!/bin/sh\n', { mode: 0o755 });
      expect(await capability()).toEqual({ fileManager: 'other' });
      vi.stubEnv('DISPLAY', '');
      vi.stubEnv('WAYLAND_DISPLAY', '');
      expect(await capability()).toEqual({ fileManager: null });
    } finally {
      vi.unstubAllEnvs();
      await rm(binDir, { recursive: true, force: true });
    }
  });

  it.each([
    ['linux', 'xdg-open', ['/repo']],
    ['darwin', 'open', ['-R', '/repo/file.txt']],
  ])('returns a controlled error when the %s launcher is unavailable', async (platform, command, args) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const child = new EventEmitter();
    child.unref = vi.fn();
    const spawn = vi.fn(() => {
      queueMicrotask(() => child.emit('error', Object.assign(new Error('not found'), { code: 'ENOENT' })));
      return child;
    });
    const handler = registerReveal({
      fsPromises: {
        access: vi.fn(async () => undefined),
        stat: vi.fn(async () => ({ isDirectory: () => false })),
      },
      spawn,
      platform,
    });

    const res = await callReveal(handler, { path: '/repo/file.txt' });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to launch file browser' });
    expect(spawn).toHaveBeenCalledWith(command, args, { windowsHide: true, stdio: 'ignore', detached: true });
    expect(child.unref).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('unrefs a detached launcher only after it spawns successfully', async () => {
    const child = new EventEmitter();
    child.unref = vi.fn();
    const spawn = vi.fn(() => {
      queueMicrotask(() => child.emit('spawn'));
      return child;
    });
    const handler = registerReveal({
      fsPromises: {
        access: vi.fn(async () => undefined),
        stat: vi.fn(async () => ({ isDirectory: () => false })),
      },
      spawn,
    });

    const res = await callReveal(handler, { path: '/repo/file.txt' });

    expect(res.body).toEqual({ success: true, path: '/repo/file.txt' });
    expect(child.unref).toHaveBeenCalledOnce();
  });

  it.each([
    [true, '/code/x’;calc;’'],
    [false, '/code/x’;calc;’/a.txt'],
  ])('keeps a Windows path out of the PowerShell command text (directory: %s)', async (isDirectory, target) => {
    const child = new EventEmitter();
    const spawn = vi.fn(() => {
      queueMicrotask(() => child.emit('exit', 0));
      return child;
    });
    const handler = registerReveal({
      fsPromises: {
        access: vi.fn(async () => undefined),
        stat: vi.fn(async () => ({ isDirectory: () => isDirectory })),
      },
      spawn,
      platform: 'win32',
    });

    const res = await callReveal(handler, { path: target });

    expect(res.body).toEqual({ success: true, path: target });
    const [program, args, options] = spawn.mock.calls[0];
    expect(program).toBe('powershell.exe');
    expect(args.join(' ')).not.toContain('calc');
    expect(Object.values(options.env)).toContain(target);
  });

  it('reports a Windows folder launch that exits with a failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const child = new EventEmitter();
    const handler = registerReveal({
      fsPromises: {
        access: vi.fn(async () => undefined),
        stat: vi.fn(async () => ({ isDirectory: () => true })),
      },
      spawn: vi.fn(() => {
        queueMicrotask(() => child.emit('exit', 1));
        return child;
      }),
      platform: 'win32',
    });

    const res = await callReveal(handler, { path: '/repo' });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Explorer launch failed with code 1' });
    error.mockRestore();
  });

  it('returns a controlled error when the launcher throws synchronously', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const spawnError = Object.assign(new Error('not found'), { code: 'ENOENT' });
    const handler = registerReveal({
      fsPromises: {
        access: vi.fn(async () => undefined),
        stat: vi.fn(async () => ({ isDirectory: () => false })),
      },
      spawn: vi.fn(() => { throw spawnError; }),
    });

    const res = await callReveal(handler, { path: '/repo/file.txt' });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to launch file browser' });
    expect(error).toHaveBeenCalledWith('Failed to reveal path:', expect.objectContaining({ cause: spawnError }));
    error.mockRestore();
  });
});

describe('fs exec output and retention', () => {
  it('caps combined output across commands without splitting UTF-8 or changing exit status', async () => {
    const letter = Buffer.from('é');
    const { spawn } = createSpawn({ chunksByCommand: {
      summary: [['stdout', letter.subarray(0, 1)], ['stdout', letter.subarray(1)], ['stderr', Buffer.from('note')]],
      report: [['stderr', Buffer.alloc(1_048_569, 'x')], ['stderr', letter], ['stdout', Buffer.from('done')]],
      finish: [['stdout', Buffer.from('finished')]],
    } });
    const routes = registerExec({ spawn });

    const res = await callExec(routes, { commands: ['summary', 'report', 'finish'], cwd: '/repo' });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    const [summary, report, finish] = res.body.results;
    expect(report).toMatchObject({ success: true, exitCode: 0, outputTruncated: true, stdout: '' });
    expect(Buffer.byteLength(report.stderr)).toBe(1_048_569);
    expect(/[^x]/u.test(report.stderr)).toBe(false);
    expect(summary).toEqual({ command: 'summary', success: true, exitCode: 0, stdout: 'é', stderr: 'note' });
    expect(finish).toMatchObject({ success: true, exitCode: 0, outputTruncated: true, stdout: '', stderr: '' });
    expect(routes.read(res.body.jobId).raw).toBe(res.raw);
  });

  it('returns an oversized result from POST without retaining it', async () => {
    // Blank commands are echoed back as invalid, so the encoded body passes the 16 MiB retention cap.
    const blank = ' '.repeat(17 * 1024 * 1024);
    const { spawn, calls } = createSpawn();
    const routes = registerExec({ spawn });

    const res = await callExec(routes, { commands: [blank], cwd: '/repo' });

    expect(res.statusCode).toBe(200);
    expect(calls).toEqual([]);
    expect(Buffer.byteLength(res.raw)).toBeGreaterThan(16 * 1024 * 1024);
    expect(res.body.results[0]).toEqual({ command: blank, success: false, error: 'Invalid command' });
    expect(routes.read(res.body.jobId).statusCode).toBe(404);

    const small = await callExec(routes, { commands: ['summary'], cwd: '/repo' });
    expect(routes.read(small.body.jobId).raw).toBe(small.raw);
  });

  it('expires completed results on the idle timer without another request', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const routes = registerExec(createSpawn());
      const { body } = await callExec(routes, { commands: ['summary'], cwd: '/repo' });

      vi.advanceTimersByTime(29 * 60_000);
      expect(routes.read(body.jobId).statusCode).toBe(200);
      vi.advanceTimersByTime(29 * 60_000);
      expect(routes.read(body.jobId).statusCode).toBe(200);
      vi.advanceTimersByTime(30 * 60_000);
      expect(routes.read(body.jobId).statusCode).toBe(404);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses an expired result when wall time advances before the timer fires', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const routes = registerExec(createSpawn());
      const { body } = await callExec(routes, { commands: ['summary'], cwd: '/repo' });

      vi.setSystemTime(Date.now() + 31 * 60_000);

      expect(routes.read(body.jobId).statusCode).toBe(404);
    } finally {
      vi.useRealTimers();
    }
  });

  it('evicts the least recently used completed result at the entry limit', async () => {
    const routes = registerExec(createSpawn());
    const request = { commands: ['summary'], cwd: '/repo' };
    const first = await callExec(routes, request);
    const second = await callExec(routes, request);
    for (let i = 2; i < 64; i += 1) await callExec(routes, request);
    expect(routes.read(first.body.jobId).statusCode).toBe(200);

    const latest = await callExec(routes, request);

    expect(routes.read(second.body.jobId).statusCode).toBe(404);
    expect(routes.read(first.body.jobId).statusCode).toBe(200);
    expect(routes.read(latest.body.jobId).raw).toBe(latest.raw);
  });

  it('accounts for encoded result bytes before retaining a completed job', async () => {
    const { spawn } = createSpawn({ chunksByCommand: { report: [['stdout', Buffer.alloc(1_048_576)]] } });
    const routes = registerExec({ spawn });
    const request = { commands: ['report'], cwd: '/repo' };
    const first = await callExec(routes, request);
    const second = await callExec(routes, request);
    const third = await callExec(routes, request);

    expect(Buffer.byteLength(third.body.results[0].stdout)).toBe(1_048_576);
    expect(third.body.results[0].outputTruncated).toBeUndefined();
    expect(routes.read(first.body.jobId).statusCode).toBe(404);
    expect(routes.read(second.body.jobId).statusCode).toBe(200);
    expect(routes.read(third.body.jobId).statusCode).toBe(200);
  });
});

describe('fs exec command timeout', () => {
  beforeEach(() => {
    process.env.OPENCHAMBER_FS_EXEC_TIMEOUT_MS = '20';
  });

  afterEach(() => {
    delete process.env.OPENCHAMBER_FS_EXEC_TIMEOUT_MS;
  });

  it('kills the POSIX process group of a timed-out command', () => {
    const kill = vi.fn();
    const child = { pid: 4242, kill: vi.fn() };

    killCommandTree(child, vi.fn(), { platform: 'linux', kill });

    expect(kill).toHaveBeenCalledWith(-4242, 'SIGKILL');
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('kills the Windows process tree with taskkill from System32', () => {
    const taskkill = new EventEmitter();
    const spawnProcess = vi.fn(() => taskkill);
    const child = { pid: 4242, kill: vi.fn() };

    killCommandTree(child, spawnProcess, { platform: 'win32', systemRoot: 'C:\\Windows' });

    expect(spawnProcess).toHaveBeenCalledWith('C:\\Windows\\System32\\taskkill.exe', ['/T', '/F', '/PID', '4242'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    taskkill.emit('exit', 0);
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('falls back to killing the shell when taskkill fails or cannot start', () => {
    for (const outcome of [['exit', 128], ['exit', null], ['error', new Error('ENOENT')]]) {
      const taskkill = new EventEmitter();
      const child = { pid: 4242, kill: vi.fn() };

      killCommandTree(child, vi.fn(() => taskkill), { platform: 'win32', systemRoot: 'C:\\Windows' });
      expect(child.kill).not.toHaveBeenCalled();
      taskkill.emit(...outcome);

      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    }
  });

  it('kills only the shell when the command has no usable pid', () => {
    const kill = vi.fn();
    const spawnProcess = vi.fn();

    for (const pid of [undefined, 0, 1]) {
      const child = { pid, kill: vi.fn() };
      killCommandTree(child, spawnProcess, { platform: 'linux', kill });
      expect(child.kill).toHaveBeenCalled();
    }

    expect(kill).not.toHaveBeenCalled();
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it('answers with a timeout result when the killed command leaves a child holding its output pipe', async () => {
    // The shell is killed on the timeout, but a command it started keeps the
    // inherited stdout pipe open, so the child process never emits 'close'.
    const childKill = vi.fn();
    const spawn = vi.fn(() => {
      const child = new EventEmitter();
      child.stdout = Object.assign(new EventEmitter(), { destroy: () => {} });
      child.stderr = Object.assign(new EventEmitter(), { destroy: () => {} });
      child.kill = childKill;
      return child;
    });
    const handler = registerExec({ spawn });

    const res = await callExec(handler, { commands: ['sleep 600'], cwd: '/repo' });

    expect(spawn.mock.calls[0][1].at(-1)).toBe('sleep 600');
    // The POSIX group kill reaches the shell's children only because the shell leads its own group.
    expect(spawn.mock.calls[0][2].detached).toBe(process.platform !== 'win32');
    expect(childKill).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(false);
    expect(res.body.results[0]).toMatchObject({
      command: 'sleep 600',
      success: false,
      error: 'Command timed out after 20ms',
    });
  });

  it('keeps the output captured before the timeout within the job limit', async () => {
    const spawn = vi.fn(() => {
      const child = new EventEmitter();
      child.stdout = Object.assign(new EventEmitter(), { destroy: () => {} });
      child.stderr = Object.assign(new EventEmitter(), { destroy: () => {} });
      child.kill = () => {};
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from('partial '));
        child.stderr.emit('data', Buffer.alloc(1_048_576, 'x'));
      });
      return child;
    });
    const routes = registerExec({ spawn });

    const res = await callExec(routes, { commands: ['build'], cwd: '/repo' });

    expect(res.body.results[0]).toMatchObject({
      command: 'build',
      success: false,
      stdout: 'partial',
      outputTruncated: true,
      error: 'Command timed out after 20ms',
    });
    expect(res.body.results[0].exitCode).toBeUndefined();
    expect(Buffer.byteLength(res.body.results[0].stderr)).toBe(1_048_576 - 'partial '.length);
    expect(routes.read(res.body.jobId).raw).toBe(res.raw);
  });

  it.skipIf(process.platform === 'win32')('answers promptly and stops the children of a real timed-out command', async () => {
    let output = '';
    const startedAt = performance.now();
    const result = runCommandInDirectory({
      shell: '/bin/sh',
      shellFlag: '-c',
      command: 'sleep 30 & echo $!; wait',
      resolvedCwd: process.cwd(),
      maxOutputBytes: 1024,
      spawn: (...args) => {
        const child = nodeSpawn(...args);
        child.stdout.on('data', (chunk) => { output += chunk; });
        return child;
      },
      execEnv: process.env,
      commandTimeoutMs: 300,
    });

    await expect(result).resolves.toMatchObject({ success: false, error: 'Command timed out after 300ms' });
    expect(performance.now() - startedAt).toBeLessThan(5_000);
    const grandchild = Number(output.trim());
    expect(grandchild).toBeGreaterThan(1);
    await vi.waitFor(() => expect(() => process.kill(grandchild, 0)).toThrow());
  });

  it('waits for a slow failing taskkill and then kills the shell', async () => {
    const taskkill = new EventEmitter();
    const child = { pid: 4242, kill: vi.fn() };
    let settled = false;
    vi.useFakeTimers();

    try {
      const done = killCommandTree(child, vi.fn(() => taskkill), { platform: 'win32', systemRoot: 'C:\\Windows' })
        .then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(10);
      expect(settled).toBe(false);
      taskkill.emit('exit', 1);
      await done;
    } finally {
      vi.useRealTimers();
    }

    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('stops a running command on shutdown, forgets one that finished and starts no later one', async () => {
    process.env.OPENCHAMBER_FS_EXEC_TIMEOUT_MS = '60000';
    // Shutdown closes command admission for the module for good, so this test
    // runs on its own module instance and leaves the shared one open.
    vi.resetModules();
    const { registerFsRoutes: register } = await import('./routes.js');
    const { stopActiveCommands: stop } = await import('./exec-command.js');
    const children = [];
    const spawn = vi.fn((_shell, args) => {
      const child = new EventEmitter();
      child.stdout = Object.assign(new EventEmitter(), { destroy: () => {} });
      child.stderr = Object.assign(new EventEmitter(), { destroy: () => {} });
      child.kill = vi.fn(() => queueMicrotask(() => child.emit('close', null, 'SIGKILL')));
      children.push(child);
      if (args.at(-1) === 'done') queueMicrotask(() => child.emit('close', 0, null));
      return child;
    });
    const routes = registerExec({ spawn, register });

    await callExec(routes, { commands: ['done'], cwd: '/repo' });
    const running = callExec(routes, { commands: ['serve', 'next'], cwd: '/repo' });
    await vi.waitFor(() => expect(children).toHaveLength(2));
    expect(children[1].kill).not.toHaveBeenCalled();
    await stop();

    expect(children[0].kill).not.toHaveBeenCalled();
    expect(children[1].kill).toHaveBeenCalledWith('SIGKILL');
    const { results } = (await running).body;
    expect(results[0]).toMatchObject({ command: 'serve', success: false });
    expect(results[1]).toMatchObject({ command: 'next', success: false, error: 'Server is shutting down' });
    expect(spawn).toHaveBeenCalledTimes(2);
  });
});

describe('fs exec git-read cache', () => {
  beforeEach(() => {
    delete process.env.OPENCHAMBER_GIT_READ_CACHE_TTL_MS;
  });

  afterEach(() => {
    delete process.env.OPENCHAMBER_GIT_READ_CACHE_TTL_MS;
  });

  it('rejects background command execution', async () => {
    const { spawn } = createSpawn();
    const handler = registerExec({ spawn });

    const res = await callExec(handler, { commands: ['id'], cwd: '/repo', background: true });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Background command execution is not allowed' });
    expect(spawn).not.toHaveBeenCalled();
  });

  it('rejects command execution outside the workspace', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { spawn } = createSpawn();
    const handler = registerExec({ spawn });

    const res = await callExec(handler, { commands: ['id'], cwd: '/' });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Path is outside of active workspace' });
    expect(spawn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('caches an allowlisted git rev-parse across identical requests', async () => {
    const command = 'git rev-parse --absolute-git-dir --git-common-dir';
    const { spawn, calls } = createSpawn({ stdoutByCommand: { [command]: '/repo/.git\n.git\n' } });
    const handler = registerExec({ spawn });

    const first = await callExec(handler, { commands: [command], cwd: '/repo' });
    const second = await callExec(handler, { commands: [command], cwd: '/repo' });

    expect(first.body.results[0].stdout).toBe('/repo/.git\n.git');
    expect(second.body.results[0].stdout).toBe('/repo/.git\n.git');
    expect(second.body.success).toBe(true);
    // Spawned once; the second request is served from cache.
    expect(calls.length).toBe(1);
  });

  it('reuses complete git reads when their output fits different job budgets', async () => {
    const command = 'git rev-parse --show-toplevel';
    const { spawn, calls } = createSpawn({ stdoutByCommand: { summary: 'note', [command]: '/repo\n' } });
    const routes = registerExec({ spawn });
    const batch = { commands: ['summary', command], cwd: '/repo' };

    const first = await callExec(routes, batch);
    const second = await callExec(routes, { commands: [command], cwd: '/repo' });
    const third = await callExec(routes, batch);

    expect(first.body.results[1].stdout).toBe('/repo');
    expect(second.body.results[0]).toEqual(first.body.results[1]);
    expect(third.body.results[1]).toEqual(first.body.results[1]);
    expect(calls).toEqual(['summary', command, 'summary']);
  });

  it('dedupes concurrent git reads only within the same output budget', async () => {
    const command = 'git rev-parse --absolute-git-dir --git-common-dir';
    const pending = [];
    const { spawn, calls } = createSpawn({
      stdoutByCommand: { report: 'x'.repeat(1_048_575), [command]: '/repo/.git\n.git\n' },
      scheduleClose(close, name) {
        if (name === command) pending.push(close);
        else queueMicrotask(close);
      },
    });
    const handler = registerExec({ spawn });

    const first = callExec(handler, { commands: [command], cwd: '/repo' });
    const second = callExec(handler, { commands: [command], cwd: '/repo' });
    const limited = callExec(handler, { commands: ['report', command], cwd: '/repo' });

    await new Promise(setImmediate);
    const readsStarted = calls.filter((call) => call === command).length;
    for (const close of pending) close();
    const [firstRes, secondRes, limitedRes] = await Promise.all([first, second, limited]);

    expect(firstRes.body.results[0].stdout).toBe('/repo/.git\n.git');
    expect(secondRes.body.results[0].stdout).toBe('/repo/.git\n.git');
    expect(limitedRes.body.results[1]).toMatchObject({ stdout: '/', outputTruncated: true });
    expect(readsStarted).toBe(2);
  });

  it('keeps the newer git read when an older overlapping read finishes last', async () => {
    const command = 'git rev-parse --absolute-git-dir';
    const pending = [];
    const stdoutByCommand = { summary: 'note', [command]: '/old/.git\n' };
    const { spawn, calls } = createSpawn({
      stdoutByCommand,
      scheduleClose(close, name) {
        if (name === command) pending.push(close);
        else queueMicrotask(close);
      },
    });
    const routes = registerExec({ spawn });

    const older = callExec(routes, { commands: [command], cwd: '/repo' });
    await new Promise(setImmediate);
    const newer = callExec(routes, { commands: ['summary', command], cwd: '/repo' });
    await new Promise(setImmediate);
    expect(pending.length).toBe(2);
    stdoutByCommand[command] = '/new/.git\n';
    pending[1]();
    await newer;
    stdoutByCommand[command] = '/old/.git\n';
    pending[0]();
    await older;

    const next = await callExec(routes, { commands: [command], cwd: '/repo' });

    expect(next.body.results[0].stdout).toBe('/new/.git');
    expect(calls.filter((call) => call === command).length).toBe(2);
  });

  it('returns the current request command for normalized cache hits', async () => {
    const firstCommand = 'git   rev-parse   --absolute-git-dir';
    const secondCommand = 'git rev-parse --absolute-git-dir';
    const { spawn, calls } = createSpawn({ stdoutByCommand: { [firstCommand]: '/repo/.git\n' } });
    const handler = registerExec({ spawn });

    const first = await callExec(handler, { commands: [firstCommand], cwd: '/repo' });
    const second = await callExec(handler, { commands: [secondCommand], cwd: '/repo' });

    expect(first.body.results[0].command).toBe(firstCommand);
    expect(second.body.results[0].command).toBe(secondCommand);
    expect(calls.length).toBe(1);
  });

  it('keys the cache by working directory', async () => {
    const command = 'git rev-parse --absolute-git-dir';
    const { spawn, calls } = createSpawn({ stdoutByCommand: { [command]: '/x/.git\n' } });
    const handler = registerExec({ spawn });

    await callExec(handler, { commands: [command], cwd: '/repo/a' });
    await callExec(handler, { commands: [command], cwd: '/repo/b' });

    expect(calls.length).toBe(2);
  });

  it('never caches non-allowlisted commands', async () => {
    const command = 'git status';
    const { spawn, calls } = createSpawn({ stdoutByCommand: { [command]: 'clean\n' } });
    const handler = registerExec({ spawn });

    await callExec(handler, { commands: [command], cwd: '/repo' });
    await callExec(handler, { commands: [command], cwd: '/repo' });

    expect(calls.length).toBe(2);
  });

  it('does not cache failed git-read results', async () => {
    const command = 'git rev-parse --absolute-git-dir';
    const { spawn, calls } = createSpawn({ stdoutByCommand: {}, exitCode: 128 });
    const handler = registerExec({ spawn });

    await callExec(handler, { commands: [command], cwd: '/repo/not-a-repo' });
    await callExec(handler, { commands: [command], cwd: '/repo/not-a-repo' });

    expect(calls.length).toBe(2);
  });

  it('keeps incomplete git-read output separate from complete cached results', async () => {
    const command = 'git rev-parse --show-toplevel';
    const { spawn, calls } = createSpawn({ stdoutByCommand: {
      report: 'x'.repeat(1_048_575),
      [command]: '/repo\n',
    } });
    const routes = registerExec({ spawn });
    const batch = { commands: ['report', command], cwd: '/repo' };
    const single = { commands: [command], cwd: '/repo' };

    const limited = await callExec(routes, batch);
    const complete = await callExec(routes, single);
    const limitedAgain = await callExec(routes, batch);
    const cached = await callExec(routes, single);

    expect(limited.body.results[1]).toMatchObject({ stdout: '/', outputTruncated: true });
    expect(complete.body.results[0].stdout).toBe('/repo');
    expect(limitedAgain.body.results[1]).toEqual(limited.body.results[1]);
    expect(cached.body.results[0]).toEqual(complete.body.results[0]);
    expect(calls.filter((call) => call === command)).toHaveLength(3);
  });

  it('disables caching when TTL is 0', async () => {
    process.env.OPENCHAMBER_GIT_READ_CACHE_TTL_MS = '0';
    const command = 'git rev-parse --absolute-git-dir';
    const { spawn, calls } = createSpawn({ stdoutByCommand: { [command]: '/repo/.git\n' } });
    const handler = registerExec({ spawn });

    await callExec(handler, { commands: [command], cwd: '/repo' });
    await callExec(handler, { commands: [command], cwd: '/repo' });

    expect(calls.length).toBe(2);
  });

  it('re-runs once a cached entry ages past the TTL', async () => {
    vi.useFakeTimers();
    try {
      const command = 'git rev-parse --absolute-git-dir';
      const { spawn, calls } = createSpawn({ stdoutByCommand: { [command]: '/repo/.git\n' } });
      const handler = registerExec({ spawn }); // default 30s TTL

      await callExec(handler, { commands: [command], cwd: '/repo' });
      vi.advanceTimersByTime(31_000);
      await callExec(handler, { commands: [command], cwd: '/repo' });

      // Stale entry is not served; a fresh subprocess fires.
      expect(calls.length).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds the cache by evicting the least-recently-used entry past the count cap', async () => {
    const command = 'git rev-parse --absolute-git-dir';
    const { spawn, calls } = createSpawn(); // exit 0, empty stdout — still cacheable
    const handler = registerExec({ spawn });

    // Fill to the 500-entry ceiling with distinct working directories.
    for (let i = 0; i < 500; i += 1) {
      await callExec(handler, { commands: [command], cwd: `/repo/worktree-${i}` });
    }
    const afterFill = calls.length;
    expect(afterFill).toBe(500);

    // One more distinct dir evicts the oldest entry (/repo/worktree-0).
    await callExec(handler, { commands: [command], cwd: '/repo/worktree-overflow' });
    // Evicted entry must re-run; a surviving entry must still be served.
    await callExec(handler, { commands: [command], cwd: '/repo/worktree-0' });   // evicted -> spawns
    await callExec(handler, { commands: [command], cwd: '/repo/worktree-499' }); // cached  -> no spawn

    expect(calls.length).toBe(afterFill + 2);
  });
});

describe('fs raw byte ranges', () => {
  const registerRawWithFile = (bytes) => {
    const open = openBytes(bytes);
    const readFile = vi.fn(async () => bytes);
    const handler = registerRaw({
      stat: async () => ({ isFile: () => true, size: bytes.length }),
      open,
      readFile,
    });
    return { handler, open, readFile };
  };

  it('answers a bytes span with 206, the span headers, and only those bytes', async () => {
    const { handler, open, readFile } = registerRawWithFile(Buffer.from('0123456789'));
    const response = createStreamingResponse();

    await handler({ query: { path: '/repo/clip.mp4' }, headers: { range: 'bytes=3-' } }, response.res);
    await response.finished;

    expect(response.statusCode).toBe(206);
    expect(response.res.getHeader('content-range')).toBe('bytes 3-9/10');
    expect(response.res.getHeader('content-length')).toBe('7');
    expect(response.res.getHeader('accept-ranges')).toBe('bytes');
    expect(response.body).toBe('3456789');
    expect(open).toHaveBeenCalledWith('/repo/clip.mp4', 'r');
    expect(readFile).not.toHaveBeenCalled();
  });

  it('streams the whole file, advertising ranges, when no span is asked for', async () => {
    const { handler, open, readFile } = registerRawWithFile(Buffer.from('0123456789'));
    const response = createStreamingResponse();

    await handler({ query: { path: '/repo/clip.mp4' }, headers: {} }, response.res);
    await response.finished;

    expect(response.statusCode).toBe(200);
    expect(response.res.getHeader('accept-ranges')).toBe('bytes');
    expect(response.res.getHeader('content-length')).toBe('10');
    expect(response.res.getHeader('content-range')).toBeUndefined();
    expect(response.body).toBe('0123456789');
    expect(open).toHaveBeenCalledWith('/repo/clip.mp4', 'r');
    expect(readFile).not.toHaveBeenCalled();
  });

  it('answers an empty file without opening it', async () => {
    const { handler, open } = registerRawWithFile(Buffer.alloc(0));
    const response = createStreamingResponse();

    await handler({ query: { path: '/repo/empty.txt' }, headers: {} }, response.res);
    await response.finished;

    expect(response.statusCode).toBe(200);
    expect(response.res.getHeader('content-length')).toBe('0');
    expect(response.body).toBe('');
    expect(open).not.toHaveBeenCalled();
  });

  it.each(['complete', 'disconnect', 'disconnect while opening'])('closes the real file handle on %s', async (scenario) => {
    const root = await mkdtemp(path.join(tmpdir(), 'oc-raw-stream-'));
    const file = path.join(root, 'clip.mp4');
    await nativeFs.writeFile(file, Buffer.alloc(256 * 1024));
    let handle;
    let stream;
    let closed;
    let bytesWritten = 0;
    const res = new Writable({
      write(chunk, _encoding, callback) {
        bytesWritten += chunk.length;
        if (scenario === 'disconnect') {
          // Leave a pending write, as with a slow client that then goes away.
          res.destroy();
        } else {
          callback();
        }
      },
    });
    Object.assign(res, {
      status() { return res; },
      type() { return res; },
      setHeader() {},
    });
    const handler = registerRaw({
      realpath: async () => file,
      stat: async () => nativeFs.stat(file),
      open: async () => {
        handle = await nativeFs.open(file, 'r');
        const createReadStream = handle.createReadStream.bind(handle);
        vi.spyOn(handle, 'createReadStream').mockImplementation((options) => {
          stream = createReadStream(options);
          closed = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('file stream did not close')), 1000);
            stream.once('close', () => {
              clearTimeout(timer);
              resolve();
            });
          });
          return stream;
        });
        if (scenario === 'disconnect while opening') res.destroy();
        return handle;
      },
    });

    try {
      await handler({ query: { path: '/repo/clip.mp4' }, headers: { range: 'bytes=0-' } }, res);
      await closed;
      expect(handle.fd).toBe(-1);
      expect(res.listenerCount('close')).toBe(0);
      if (scenario === 'complete') expect(bytesWritten).toBe(256 * 1024);
      if (scenario === 'disconnect') expect(bytesWritten).toBeGreaterThan(0);
      if (scenario === 'disconnect while opening') expect(bytesWritten).toBe(0);
    } finally {
      // Also clean up the descriptor when running against the broken version.
      stream?.destroy();
      if (handle) await handle.close();
      await rm(root, { recursive: true, force: true });
    }
  }, 2000);

  it('closes the file handle when stream creation throws', async () => {
    const close = vi.fn(async () => {});
    const handler = registerRaw({
      stat: async () => ({ isFile: () => true, size: 10 }),
      open: async () => ({
        createReadStream: () => { throw new Error('stream setup failed'); },
        close,
      }),
    });
    const res = createMockResponse();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await handler({ query: { path: '/repo/clip.mp4' }, headers: { range: 'bytes=0-' } }, res);
      expect(close).toHaveBeenCalledOnce();
      expect(res.statusCode).toBe(500);
    } finally {
      log.mockRestore();
    }
  });

  it('rejects a span past the end with 416 and the file size', async () => {
    const { handler, open } = registerRawWithFile(Buffer.from('0123456789'));
    const res = createMockResponse();
    res.end = vi.fn(() => res);

    await handler({ query: { path: '/repo/clip.mp4' }, headers: { range: 'bytes=10-' } }, res);

    expect(res.statusCode).toBe(416);
    expect(res.getHeader('content-range')).toBe('bytes */10');
    expect(res.end).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('fs raw document isolation', () => {
  it.each(['html', 'htm', 'xhtml', 'svg', 'xml', 'js', 'mjs'])('sandboxes raw .%s documents', async (ext) => {
    const handler = registerRaw({
      stat: async () => ({ isFile: () => true, size: 7 }),
      open: openBytes(Buffer.from('content')),
    });
    const { res, statusCode, body } = await callRaw(handler, { path: `/repo/file.${ext}` });
    expect(statusCode).toBe(200);
    expect(body).toBe('content');
    expect(res.getHeader('content-security-policy')).toBe('sandbox');
    expect(res.getHeader('x-content-type-options')).toBe('nosniff');
    if (ext === 'svg') expect(res.getHeader('content-disposition')).toBeUndefined();
    if (['html', 'htm', 'xhtml'].includes(ext)) {
      expect(res.getHeader('content-disposition')).toMatch(/^attachment;/);
    }
  });
});

describe('fs raw download Content-Disposition', () => {
  it('uses RFC 5987 filename*= encoding for non-ASCII filenames on download', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isFile: () => true, size: 7 })),
      open: openBytes(Buffer.from('content')),
    };
    const handler = registerRaw(fsPromises);

    const res = await callRaw(handler, {
      path: '/repo/文件.txt',
      download: 'true',
    });

    expect(res.statusCode).toBe(200);
    const cd = res.res.getHeader('content-disposition');
    expect(cd).toContain("filename*=UTF-8''");
    expect(cd).toContain(encodeURIComponent('文件.txt'));
    // ASCII fallback strips non-ASCII chars, leaving extension
    expect(cd).toContain('filename=".txt"');
  });

  it('uses plain filename for ASCII-only filenames on download', async () => {
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => targetPath),
      stat: vi.fn(async () => ({ isFile: () => true, size: 7 })),
      open: openBytes(Buffer.from('content')),
    };
    const handler = registerRaw(fsPromises);

    const res = await callRaw(handler, { path: '/repo/readme.txt', download: 'true' });

    expect(res.statusCode).toBe(200);
    const cd = res.res.getHeader('content-disposition');
    expect(cd).toContain('filename="readme.txt"');
    expect(cd).toContain("filename*=UTF-8''readme.txt");
  });
});

describe('fs list symlink path space (issue 2627)', () => {
  const registerList = (fsPromises) => {
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: async (targetPath) => targetPath,
        ...fsPromises,
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: '/workspace' }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    return getRoute('GET', '/api/fs/list');
  };

  const callList = async (handler, query) => {
    const res = createMockResponse();
    await handler({ query }, res);
    return res;
  };

  it.each(['/real/pkg', '/workspace/pkg'])('keeps requested entry paths when the directory resolves to %s', async (realDirectory) => {
    const dirents = [
      {
        name: 'src',
        isDirectory: () => true,
        isSymbolicLink: () => false,
        isFile: () => false,
      },
      {
        name: 'README.md',
        isDirectory: () => false,
        isSymbolicLink: () => false,
        isFile: () => true,
      },
    ];
    const fsPromises = {
      realpath: vi.fn(async (targetPath) => (
        targetPath === '/workspace/pkg' ? realDirectory : targetPath
      )),
      stat: vi.fn(async () => ({ isDirectory: () => true })),
      readdir: vi.fn(async () => dirents),
    };
    const handler = registerList(fsPromises);

    const res = await callList(handler, { path: '/workspace/pkg' });

    expect(res.statusCode).toBe(200);
    expect(res.body.path).toBe('/workspace/pkg');
    expect(res.body.entries).toEqual([
      {
        name: 'src',
        path: '/workspace/pkg/src',
        isDirectory: true,
        isFile: false,
        isSymbolicLink: false,
      },
      {
        name: 'README.md',
        path: '/workspace/pkg/README.md',
        isDirectory: false,
        isFile: true,
        isSymbolicLink: false,
      },
    ]);
    expect(fsPromises.readdir).toHaveBeenCalledWith(realDirectory, { withFileTypes: true });
  });

  for (const code of ['EACCES', 'EPERM']) {
    it(`maps ${code} to the os-permission contract`, async () => {
      const error = Object.assign(new Error('denied'), { code });
      const handler = registerList({
        stat: vi.fn(async () => ({ isDirectory: () => true })),
        readdir: vi.fn(async () => { throw error; }),
      });

      const res = await callList(handler, { path: '/workspace/protected' });

      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({ error: 'Access to directory denied', reason: 'os-permission' });
    });
  }
});

describe('fs git-dirs', () => {
  const createDirent = (name, type) => ({
    name,
    isDirectory: () => type === 'dir',
    isFile: () => type === 'file',
    isSymbolicLink: () => type === 'symlink',
  });

  // tree maps directory path -> [[name, type], ...]
  const registerGitDirs = (tree, { stat, readdir: readdirOverride, realpath } = {}) => {
    const { app, getRoute } = createRouteRegistry();
    const readdir = readdirOverride ?? vi.fn(async (dirPath) => (tree[dirPath] ?? []).map(([name, type]) => createDirent(name, type)));
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: realpath ?? (async (targetPath) => targetPath),
        stat: stat ?? vi.fn(async (targetPath) => ({ isDirectory: () => Boolean(tree[targetPath]) })),
        readdir,
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: '/workspace' }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    return { handler: getRoute('GET', '/api/fs/git-dirs'), readdir };
  };

  const callGitDirs = async (handler, query) => {
    const res = createMockResponse();
    await handler({ query: query ?? {} }, res);
    return res;
  };

  it('walks past the root\'s own .git and never reports the root', async () => {
    // A root repository with no commits yet hides nothing below it (#4886);
    // the client asks for it and decides from the root's status.
    const { handler } = registerGitDirs({
      '/workspace': [['.git', 'dir'], ['proj-a', 'dir'], ['docs', 'dir']],
      '/workspace/docs': [['readme.txt', 'file']],
      '/workspace/proj-a': [['.git', 'dir'], ['src', 'dir']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      path: '/workspace',
      repositories: [{ path: '/workspace/proj-a', name: 'proj-a' }],
      complete: true,
    });
  });

  it('finds nested repositories with a .git directory', async () => {
    const { handler } = registerGitDirs({
      '/workspace': [['proj-a', 'dir'], ['proj-b', 'dir']],
      '/workspace/proj-a': [['.git', 'dir'], ['src', 'dir']],
      '/workspace/proj-a/src': [['index.ts', 'file']],
      '/workspace/proj-b': [['.git', 'dir']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body.repositories).toEqual([
      { path: '/workspace/proj-a', name: 'proj-a' },
      { path: '/workspace/proj-b', name: 'proj-b' },
    ]);
  });

  it('finds direct child repositories before an early subtree exhausts the folder budget, and reports the walk incomplete', async () => {
    const tree = {
      '/workspace': [['a-artifacts', 'dir'], ['z-service', 'dir']],
      '/workspace/a-artifacts': [],
      '/workspace/z-service': [['.git', 'dir']],
    };
    for (let index = 0; index < 3100; index += 1) {
      const name = `output-${index}`;
      tree['/workspace/a-artifacts'].push([name, 'dir']);
      tree[`/workspace/a-artifacts/${name}`] = [];
    }
    const { handler, readdir } = registerGitDirs(tree);

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body.repositories).toEqual([{ path: '/workspace/z-service', name: 'z-service' }]);
    expect(res.body.complete).toBe(false);
    expect(readdir).toHaveBeenCalledTimes(3000);
  });

  it('reports a walk that only the depth limit cut as complete', async () => {
    const { handler, readdir } = registerGitDirs({
      '/workspace': [['one', 'dir']],
      '/workspace/one': [['two', 'dir']],
      '/workspace/one/two': [['three', 'dir']],
      '/workspace/one/two/three': [['.git', 'dir'], ['four', 'dir']],
      '/workspace/one/two/three/four': [['.git', 'dir']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.body.repositories).toEqual([{ path: '/workspace/one/two/three', name: 'three' }]);
    expect(res.body.complete).toBe(true);
    expect(readdir).not.toHaveBeenCalledWith('/workspace/one/two/three/four', { withFileTypes: true });
  });

  it('returns shallower repositories before deeper ones in deterministic sibling order', async () => {
    const { handler } = registerGitDirs({
      '/workspace': [['z-service', 'dir'], ['a-group', 'dir'], ['m-service', 'dir']],
      '/workspace/a-group': [['nested', 'dir']],
      '/workspace/a-group/nested': [['.git', 'dir']],
      '/workspace/m-service': [['.git', 'dir']],
      '/workspace/z-service': [['.git', 'dir']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.body.repositories.map((repo) => repo.path)).toEqual([
      '/workspace/m-service',
      '/workspace/z-service',
      '/workspace/a-group/nested',
    ]);
  });

  it('treats a .git file (linked worktree) as a repository boundary', async () => {
    const { handler } = registerGitDirs({
      '/workspace': [['worktree', 'dir']],
      '/workspace/worktree': [['.git', 'file']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body.repositories).toEqual([{ path: '/workspace/worktree', name: 'worktree' }]);
  });

  it('lists repositories inside repositories after every repository outside one', async () => {
    const { handler } = registerGitDirs({
      '/workspace': [['api', 'dir'], ['group', 'dir'], ['web', 'dir']],
      '/workspace/api': [['.git', 'dir'], ['sdk', 'dir']],
      '/workspace/api/sdk': [['.git', 'file'], ['plugin', 'dir']],
      '/workspace/api/sdk/plugin': [['.git', 'dir']],
      '/workspace/group': [['deep', 'dir']],
      '/workspace/group/deep': [['tool', 'dir']],
      '/workspace/group/deep/tool': [['.git', 'dir']],
      '/workspace/web': [['.git', 'dir']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body.repositories.map((repo) => repo.path)).toEqual([
      '/workspace/api',
      '/workspace/web',
      '/workspace/group/deep/tool',
      '/workspace/api/sdk',
      '/workspace/api/sdk/plugin',
    ]);
    expect(res.body.complete).toBe(true);
  });

  it('reaches every repository outside the others before spending the budget inside them', async () => {
    const tree = {
      '/workspace': [['work', 'dir']],
      '/workspace/work': [['client', 'dir']],
      '/workspace/work/client': [['project', 'dir']],
      '/workspace/work/client/project': [['.git', 'dir']],
    };
    const services = Array.from({ length: 55 }, (_, index) => `/workspace/service-${String(index).padStart(2, '0')}`);
    for (const service of services) {
      tree['/workspace'].push([path.posix.basename(service), 'dir']);
      tree[service] = [['.git', 'dir']];
      for (let first = 0; first < 8; first += 1) {
        tree[service].push([`first-${first}`, 'dir']);
        tree[`${service}/first-${first}`] = Array.from({ length: 7 }, (_, second) => [`second-${second}`, 'dir']);
      }
    }
    const { handler } = registerGitDirs(tree);

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.body.repositories.map((repo) => repo.path)).toEqual([...services, '/workspace/work/client/project']);
    expect(res.body.complete).toBe(false);
  });

  it('skips junk directories', async () => {
    const { handler, readdir } = registerGitDirs({
      '/workspace': [['node_modules', 'dir'], ['dist', 'dir'], ['real', 'dir']],
      '/workspace/node_modules': [['dep', 'dir']],
      '/workspace/node_modules/dep': [['.git', 'dir']],
      '/workspace/dist': [['.git', 'dir']],
      '/workspace/real': [['.git', 'dir']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body.repositories).toEqual([{ path: '/workspace/real', name: 'real' }]);
    expect(res.body.complete).toBe(true);
    expect(readdir).not.toHaveBeenCalledWith('/workspace/node_modules', { withFileTypes: true });
  });

  it('follows symlinked directories and reports repositories under the link path', async () => {
    // /workspace groups repositories kept elsewhere through links.
    const links = { '/workspace/api': '/src/api', '/workspace/web': '/src/web' };
    const { handler } = registerGitDirs({
      '/workspace': [['api', 'symlink'], ['web', 'symlink'], ['notes.md', 'symlink']],
      '/workspace/api': [['.git', 'dir']],
      '/workspace/web': [['.git', 'file']],
    }, {
      realpath: async (targetPath) => links[targetPath] ?? targetPath,
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body.repositories).toEqual([
      { path: '/workspace/api', name: 'api' },
      { path: '/workspace/web', name: 'web' },
    ]);
    // `notes.md` is a link to a file: nothing was left unread.
    expect(res.body.complete).toBe(true);
  });

  it('walks each real directory once, so a link loop or a second link to a repository does not repeat it', async () => {
    const links = { '/workspace/loop': '/workspace', '/workspace/again': '/workspace/real' };
    const { handler, readdir } = registerGitDirs({
      '/workspace': [['again', 'symlink'], ['loop', 'symlink'], ['real', 'dir']],
      '/workspace/real': [['.git', 'dir']],
      '/workspace/again': [['.git', 'dir']],
      '/workspace/loop': [['again', 'symlink'], ['loop', 'symlink'], ['real', 'dir']],
    }, {
      realpath: async (targetPath) => links[targetPath] ?? targetPath,
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.statusCode).toBe(200);
    expect(res.body.repositories).toEqual([{ path: '/workspace/again', name: 'again' }]);
    expect(readdir).toHaveBeenCalledTimes(2);
  });

  it('returns repositories in deterministic order', async () => {
    const { handler } = registerGitDirs({
      '/workspace': [['zebra', 'dir'], ['alpha', 'dir']],
      '/workspace/zebra': [['.git', 'dir']],
      '/workspace/alpha': [['.git', 'dir']],
    });

    const res = await callGitDirs(handler, { path: '/workspace' });

    expect(res.body.repositories.map((repo) => repo.name)).toEqual(['alpha', 'zebra']);
  });

  it('returns 400 when path is missing', async () => {
    const { handler } = registerGitDirs({});

    const res = await callGitDirs(handler, {});

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('Path is required');
  });

  it('returns 400 when the path is not a directory', async () => {
    const { handler } = registerGitDirs({
      '/workspace': [['file.txt', 'file']],
    }, {
      stat: vi.fn(async (targetPath) => ({ isDirectory: () => targetPath !== '/workspace/file.txt' })),
    });

    const res = await callGitDirs(handler, { path: '/workspace/file.txt' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Specified path is not a directory', reason: 'not-directory' });
  });

  it('returns 404 when the directory does not exist', async () => {
    const error = Object.assign(new Error('missing'), { code: 'ENOENT' });
    const { handler } = registerGitDirs({}, {
      stat: vi.fn(async () => { throw error; }),
    });

    const res = await callGitDirs(handler, { path: '/workspace/missing' });

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Directory not found', reason: 'not-found' });
  });

  for (const code of ['EACCES', 'EPERM']) {
    it(`maps root ${code} to the os-permission contract`, async () => {
      const error = Object.assign(new Error('denied'), { code });
      const { handler } = registerGitDirs({}, {
        stat: vi.fn(async () => ({ isDirectory: () => true })),
        readdir: vi.fn(async () => { throw error; }),
      });

      const res = await callGitDirs(handler, { path: '/workspace' });

      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({ error: 'Access to directory denied', reason: 'os-permission' });
    });
  }

  for (const failing of ['readdir', 'realpath', 'stat']) {
    it(`skips a subtree whose ${failing} fails and reports the walk incomplete`, async () => {
      const tree = {
        '/workspace': [['blocked', failing === 'stat' ? 'symlink' : 'dir'], ['open', 'dir']],
        '/workspace/open': [['.git', 'dir']],
      };
      const blockedError = Object.assign(new Error('denied'), { code: 'EACCES' });
      const failsOnBlocked = (name, answer) => async (dirPath) => {
        if (failing === name && dirPath === '/workspace/blocked') {
          throw blockedError;
        }
        return answer(dirPath);
      };
      const { handler } = registerGitDirs(tree, {
        readdir: vi.fn(failsOnBlocked('readdir', (dirPath) => (tree[dirPath] ?? []).map(([name, type]) => createDirent(name, type)))),
        realpath: failsOnBlocked('realpath', (dirPath) => dirPath),
        stat: failsOnBlocked('stat', (targetPath) => ({ isDirectory: () => Boolean(tree[targetPath]) })),
      });

      const res = await callGitDirs(handler, { path: '/workspace' });

      expect(res.statusCode).toBe(200);
      expect(res.body.repositories).toEqual([{ path: '/workspace/open', name: 'open' }]);
      expect(res.body.complete).toBe(false);
    });
  }

  for (const code of ['ENOENT', 'ENOTDIR', 'ELOOP']) {
    it(`calls the walk complete when a link leads to no directory (${code})`, async () => {
      const tree = {
        '/workspace': [['gone', 'symlink'], ['open', 'dir']],
        '/workspace/open': [['.git', 'dir']],
      };
      const { handler } = registerGitDirs(tree, {
        stat: async (targetPath) => {
          if (targetPath === '/workspace/gone') {
            throw Object.assign(new Error('no directory'), { code });
          }
          return { isDirectory: () => Boolean(tree[targetPath]) };
        },
      });

      const res = await callGitDirs(handler, { path: '/workspace' });

      expect(res.body.repositories).toEqual([{ path: '/workspace/open', name: 'open' }]);
      expect(res.body.complete).toBe(true);
    });
  }
});

describe('fs stat directory scope (issue 3019)', () => {
  // Wires the real project-directory runtime so the stat route resolves the
  // workspace exactly as the server does: explicit x-opencode-directory header
  // first, then the settings.lastDirectory fallback. The renderer's file
  // reference probes must send the header because lastDirectory reflects the
  // directory the UI last browsed, not the session's directory.
  const registerStatWithProjectDirectoryRuntime = () => {
    const projectDirectoryRuntime = createProjectDirectoryRuntime({
      fsPromises: {
        stat: async (targetPath) => {
          if (targetPath === '/repo-a' || targetPath === '/repo-b') {
            return { isDirectory: () => true };
          }
          return { isDirectory: () => false, isFile: () => true, size: 12 };
        },
        realpath: async (targetPath) => targetPath,
      },
      path: { resolve: (p) => path.posix.resolve(p) },
      normalizeDirectoryPath: (p) => p,
      readSettingsFromDiskMigrated: async () => ({ lastDirectory: '/repo-a', projects: [] }),
      getReadSettingsFromDiskMigrated: undefined,
      sanitizeProjects: (input) => input,
    });

    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: async (targetPath) => targetPath,
        stat: async (targetPath) => (
          targetPath === '/repo-b'
            ? { isDirectory: () => true, mtimeMs: 123 }
            : { isFile: () => true, size: 12, mtimeMs: 456 }
        ),
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: projectDirectoryRuntime.resolveProjectDirectory,
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    return getRoute('GET', '/api/fs/stat');
  };

  const callStat = async (handler, { headers = {}, query }) => {
    const res = createMockResponse();
    const req = {
      query,
      get: (name) => headers[name.toLowerCase()] ?? undefined,
    };
    await handler(req, res);
    return res;
  };

  it('rejects a stat for a file under the session directory when only lastDirectory resolves the workspace', async () => {
    const handler = registerStatWithProjectDirectoryRuntime();

    const res = await callStat(handler, { query: { path: '/repo-b/src/index.ts', optional: 'true' } });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Path is outside of active workspace' });
  });

  it('accepts the same stat when the session directory rides the x-opencode-directory header', async () => {
    const handler = registerStatWithProjectDirectoryRuntime();

    const res = await callStat(handler, {
      headers: { 'x-opencode-directory': '/repo-b' },
      query: { path: '/repo-b/src/index.ts', optional: 'true' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.isFile).toBe(true);
  });

});

describe('fs stat directory error handling', () => {
  it('loads in Node without workspace node_modules, as packaged desktop does', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'openchamber-fs-import-'));
    try {
      await mkdir(path.join(directory, 'fs'));
      await mkdir(path.join(directory, 'git'));
      await mkdir(path.join(directory, 'shared'));
      const helpers = (await readdir(new URL('./', import.meta.url))).filter((name) => name.endsWith('.ts') && !name.includes('.test.'));
      const require = createRequire(import.meta.url);
      const compiler = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin/tsc');
      execFileSync(process.execPath, [
        compiler, '--ignoreConfig', '--noCheck', '--noResolve', '--target', 'ES2022', '--module', 'ESNext',
        '--rootDir', fileURLToPath(new URL('../', import.meta.url)),
        '--outDir', directory,
        ...helpers.map((name) => fileURLToPath(new URL(`./${name}`, import.meta.url))),
        fileURLToPath(new URL('../git/redaction.ts', import.meta.url)),
        fileURLToPath(new URL('../git/git-launch.ts', import.meta.url)),
        fileURLToPath(new URL('../git/ignored-paths.ts', import.meta.url)),
        fileURLToPath(new URL('../git/directory-entry.ts', import.meta.url)),
        fileURLToPath(new URL('../git-process/index.ts', import.meta.url)),
         fileURLToPath(new URL('../shared/object-guards.ts', import.meta.url)),
        fileURLToPath(new URL('../shared/keyed-serializer.ts', import.meta.url)),
         fileURLToPath(new URL('../path-realpath-cache.ts', import.meta.url)),
        fileURLToPath(new URL('../process-title.ts', import.meta.url)),
        fileURLToPath(new URL('../tunnels/executable-search.ts', import.meta.url)),
        ...['index', 'probe-process', 'while-reachable'].map((name) => fileURLToPath(new URL(`../directory-reachability/${name}.ts`, import.meta.url))),
      ], { cwd: directory, stdio: 'pipe' });
      await copyFile(new URL('../shared/guards.ts', import.meta.url), path.join(directory, 'shared/guards.js'));
      // zod is one of the web package's bundleDependencies, so it ships inside the package; nothing else does.
      await mkdir(path.join(directory, 'node_modules'));
      await symlink(path.dirname(require.resolve('zod/package.json')), path.join(directory, 'node_modules/zod'), 'junction');
      expect(() => execFileSync('node', [
        '--input-type=module',
        '--eval',
        'await import(process.argv[1])',
        pathToFileURL(path.join(directory, 'fs/routes.js')).href,
      ], { cwd: directory, stdio: 'pipe' })).not.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('returns directory-missing reasons and permission errors for directory stat', async () => {
    const { app, getRoute } = createRouteRegistry();
    const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' });
    const enotdir = Object.assign(new Error('not a directory'), { code: 'ENOTDIR' });
    const eacces = Object.assign(new Error('denied'), { code: 'EACCES' });
    const stat = vi.fn(async (targetPath) => {
      if (targetPath === '/repo-b') throw enoent;
      if (targetPath === '/repo-b/file.txt/child') throw enotdir;
      if (targetPath === '/repo-b/protected') throw eacces;
      if (targetPath === '/repo-b/file.txt') return { isDirectory: () => false };
      if (targetPath === '/repo-b/failure') throw new Error('unavailable');
      return { isDirectory: () => true, mtimeMs: 1 };
    });
    const readdir = vi.fn(async () => []);
    const callStat = async (handler, { headers = {}, query }) => {
      const res = createMockResponse();
      const req = {
        url: `/api/fs/directory-stat?${new URLSearchParams(query)}`,
        query,
        get: (name) => headers[name.toLowerCase()] ?? undefined,
      };
      await handler(req, res);
      return res;
    };
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: async (targetPath) => targetPath,
        stat,
        readdir,
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: '/repo' }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    const handler = getRoute('GET', '/api/fs/directory-stat');

    const available = await callStat(handler, { query: { path: '/other-project' } });
    expect(available.statusCode).toBe(200);
    expect(available.body).toEqual({ isDirectory: true });
    expect(available.getHeader('Cache-Control')).toBe('no-store');
    expect(stat).toHaveBeenCalledTimes(1);

    const invalid = await callStat(handler, { query: { path: ' ' } });
    expect(invalid.statusCode).toBe(400);
    expect(stat).toHaveBeenCalledTimes(1);

    for (const query of ['path=/repo&path=/other', 'path[]=/repo', '']) {
      const malformed = createMockResponse();
      await handler({ url: `/api/fs/directory-stat?${query}` }, malformed);
      expect(malformed.statusCode).toBe(400);
    }
    expect(stat).toHaveBeenCalledTimes(1);

    const missing = await callStat(handler, { headers: { 'x-opencode-directory': '/repo-b' }, query: { path: '/repo-b', directory: 'true' } });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toEqual({ error: 'Directory not found', reason: 'not-found' });

    const notDir = await callStat(handler, { headers: { 'x-opencode-directory': '/repo-b' }, query: { path: '/repo-b/file.txt/child', directory: 'true' } });
    expect(notDir.statusCode).toBe(400);
    expect(notDir.body).toEqual({ error: 'Specified path is not a directory', reason: 'not-directory' });

    const denied = await callStat(handler, { headers: { 'x-opencode-directory': '/repo-b' }, query: { path: '/repo-b/protected', directory: 'true' } });
    expect(denied.statusCode).toBe(403);
    expect(denied.body).toEqual({ error: 'Access to directory denied', reason: 'os-permission' });

    const file = await callStat(handler, { query: { path: '/repo-b/file.txt' } });
    expect(file.statusCode).toBe(400);
    expect(file.body.reason).toBe('not-directory');

    const failure = await callStat(handler, { query: { path: '/repo-b/failure' } });
    expect(failure.statusCode).toBe(500);
    expect(failure.body).toEqual({ error: 'Failed to stat directory' });
    expect(readdir).not.toHaveBeenCalled();
  });

  it('answers many directory stats in one request, isolating failures per path', async () => {
    const { app, getRoute } = createRouteRegistry();
    const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' });
    const stat = vi.fn(async (targetPath) => {
      if (targetPath === '/gone') throw enoent;
      if (targetPath === '/file') return { isDirectory: () => false };
      return { isDirectory: () => true, dev: 1n, ino: { '/repo': 10n, '/link': 10n }[targetPath] ?? 0n };
    });
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: async (targetPath) => {
          if (targetPath === '/unresolvable') throw new Error('loop');
          return targetPath === '/link' ? '/repo' : targetPath;
        },
        stat,
        readdir: vi.fn(async () => []),
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: '/repo' }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    const handler = getRoute('POST', '/api/fs/directory-stats');

    const response = createMockResponse();
    await handler({ body: { paths: ['/repo', '/link', '/unresolvable', '/gone', '/file'] } }, response);
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ results: [
      { path: '/repo', isDirectory: true, realPath: '/repo', fileId: '1:10' },
      { path: '/link', isDirectory: true, realPath: '/repo', fileId: '1:10' },
      { path: '/unresolvable', isDirectory: true },
      { path: '/gone', isDirectory: false, reason: 'not-found' },
      { path: '/file', isDirectory: false, reason: 'not-directory' },
    ] });

    const invalid = createMockResponse();
    await handler({ body: { paths: [] } }, invalid);
    expect(invalid.statusCode).toBe(400);

    const tooMany = createMockResponse();
    await handler({ body: { paths: Array.from({ length: 201 }, (_, index) => `/repo-${index}`) } }, tooMany);
    expect(tooMany.statusCode).toBe(400);
  });
});

describe('fs managed chats root', () => {
  const registerWithChatsRoot = ({ managedChatsRoot, fsPromises = {}, resolveProjectDirectory = async () => ({ directory: '/repo' }) } = {}) => {
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: async (targetPath) => targetPath,
        mkdir: async () => undefined,
        ...fsPromises,
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory,
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config/openchamber',
      managedChatsRoot,
    });
    return {
      home: getRoute('GET', '/api/fs/home'),
      mkdir: getRoute('POST', '/api/fs/mkdir'),
    };
  };

  it('exposes the default chats root next to the home directory', async () => {
    const { home } = registerWithChatsRoot();

    const res = createMockResponse();
    await home(undefined, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.home).toBe('/home/user');
    expect(res.body.chatsRoot).toBe('/home/user/.config/openchamber/chats');
  });

  it('exposes a relocated chats root when OPENCHAMBER_CHATS_DIR is configured upstream', async () => {
    const { home } = registerWithChatsRoot({ managedChatsRoot: '/srv/openchamber-chats' });

    const res = createMockResponse();
    await home(undefined, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.chatsRoot).toBe('/srv/openchamber-chats');
  });

  it('fails home lookup on permission errors and retries the next request', async () => {
    const failure = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    let inaccessible = true;
    const { home } = registerWithChatsRoot({ fsPromises: {
      realpath: async directory => { if (inaccessible) throw failure; return directory; },
    } });
    const failed = createMockResponse();
    await home(undefined, failed);
    expect(failed.statusCode).toBe(500);
    expect(failed.body).toEqual({ error: 'permission denied' });
    inaccessible = false;
    const recovered = createMockResponse();
    await home(undefined, recovered);
    expect(recovered.statusCode).toBe(200);
    expect(recovered.body.chatsRoot).toBe('/home/user/.config/openchamber/chats');
  });

  it('keeps an accessible relocated root available when legacy alias lookup fails', async () => {
    const { home } = registerWithChatsRoot({
      managedChatsRoot: '/srv/chat-alias',
      fsPromises: {
        realpath: async directory => {
          if (directory === '/srv/chat-alias') return '/storage/chats';
          throw Object.assign(new Error('legacy root is inaccessible'), { code: 'EACCES' });
        },
      },
    });
    const response = createMockResponse();
    await home(undefined, response);
    expect(response.statusCode).toBe(200);
    expect(response.body.canonicalChatsRoot).toBe('/storage/chats');
    expect(response.body.canonicalLegacyChatsRoot).toBeUndefined();
  });

  it('allows mkdir inside the relocated chats root outside the active workspace', async () => {
    const mkdirCalls = [];
    const { mkdir } = registerWithChatsRoot({
      managedChatsRoot: '/srv/openchamber-chats',
      fsPromises: {
        mkdir: async (targetPath) => {
          mkdirCalls.push(targetPath);
        },
      },
    });

    const res = createMockResponse();
    await mkdir({ body: { path: '/srv/openchamber-chats/2026-08-25/session-a' } }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(mkdirCalls).toEqual(['/srv/openchamber-chats/2026-08-25/session-a']);
  });

  it('accepts a canonical relocated root even when the config root cannot be resolved', async () => {
    const { mkdir } = registerWithChatsRoot({
      managedChatsRoot: '/srv/chat-alias',
      fsPromises: {
        realpath: async directory => {
          if (directory === '/srv/chat-alias') return '/storage/chats';
          if (directory.startsWith('/home/user/.config/openchamber')) {
            throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
          }
          if (directory.startsWith('/storage/chats/')) {
            throw Object.assign(new Error('missing'), { code: 'ENOENT' });
          }
          return directory;
        },
      },
    });
    const response = createMockResponse();
    await mkdir({ body: { path: '/storage/chats/day/session-a' } }, response);
    expect(response.statusCode).toBe(200);
    expect(response.body.path).toBe('/storage/chats/day/session-a');
  });

  it('stops mkdir when the parent inside the chats root cannot be resolved', async () => {
    const mkdirCalls = [];
    const { mkdir } = registerWithChatsRoot({
      managedChatsRoot: '/srv/openchamber-chats',
      fsPromises: {
        realpath: async directory => {
          if (directory === '/srv/openchamber-chats/day') {
            throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
          }
          return directory;
        },
        mkdir: async (targetPath) => { mkdirCalls.push(targetPath); },
      },
    });
    const response = createMockResponse();
    await mkdir({ body: { path: '/srv/openchamber-chats/day/session-a' } }, response);
    expect(response.statusCode).toBe(403);
    expect(mkdirCalls).toEqual([]);
  });

  it('still rejects mkdir outside the workspace and all managed roots', async () => {
    const { mkdir } = registerWithChatsRoot({ managedChatsRoot: '/srv/openchamber-chats' });

    const res = createMockResponse();
    await mkdir({ body: { path: '/etc/passwd-holder' } }, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Path is outside of active workspace' });
  });

  describe('with no project open', () => {
    const noProject = async () => ({ directory: null, error: 'Directory parameter or active project is required' });

    it('allows mkdir inside the chats root', async () => {
      const mkdirCalls = [];
      const { mkdir } = registerWithChatsRoot({
        resolveProjectDirectory: noProject,
        fsPromises: { mkdir: async (targetPath) => { mkdirCalls.push(targetPath); } },
      });

      const res = createMockResponse();
      await mkdir({ body: { path: '/home/user/.config/openchamber/chats/2026-10-12/session-a' } }, res);

      expect(res.statusCode).toBe(200);
      expect(mkdirCalls).toEqual(['/home/user/.config/openchamber/chats/2026-10-12/session-a']);
    });

    it('allows mkdir inside the canonical chats root', async () => {
      const { mkdir } = registerWithChatsRoot({
        managedChatsRoot: '/srv/chat-alias',
        resolveProjectDirectory: noProject,
        fsPromises: { realpath: async (directory) => (directory === '/srv/chat-alias' ? '/storage/chats' : directory) },
      });

      const res = createMockResponse();
      await mkdir({ body: { path: '/storage/chats/day/session-a' } }, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.path).toBe('/storage/chats/day/session-a');
    });

    it('rejects the config root and everything else outside the chats root', async () => {
      const mkdirCalls = [];
      const { mkdir } = registerWithChatsRoot({
        resolveProjectDirectory: noProject,
        fsPromises: { mkdir: async (targetPath) => { mkdirCalls.push(targetPath); } },
      });

      for (const target of ['/home/user/.config/openchamber/extensions', '/home/user/.config/openchamber', '/home/user/projects/app']) {
        const res = createMockResponse();
        await mkdir({ body: { path: target } }, res);
        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual({ error: 'Directory parameter or active project is required' });
      }
      expect(mkdirCalls).toEqual([]);
    });
  });
});

describe('canonical managed roots with real filesystem aliases', () => {
  const setup = async (context, { relocated = false, caseAlias = false, project = true } = {}) => {
    const root = await nativeFs.mkdtemp(path.join(tmpdir(), 'oc-canonical-chats-'));
    context.onTestFinished(() => nativeFs.rm(root, { recursive: true, force: true }));
    const home = path.join(root, 'Home');
    await nativeFs.mkdir(home);
    const reportedHome = path.join(root, caseAlias ? 'home' : 'home-alias');
    if (!caseAlias) await nativeFs.symlink(home, reportedHome, 'junction');
    const config = path.join(reportedHome, '.config/openchamber');
    const rawChats = relocated ? path.join(reportedHome, 'scratch/chats') : path.join(config, 'chats');
    const canonicalHome = await nativeFs.realpath(home);
    if (caseAlias && await nativeFs.realpath(reportedHome).catch(() => null) !== canonicalHome) {
      context.skip('This volume distinguishes Home from home');
    }
    const canonicalChats = path.join(canonicalHome, relocated ? 'scratch/chats' : '.config/openchamber/chats');
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => reportedHome }, path, fsPromises: nativeFs,
      normalizeDirectoryPath: value => value,
      resolveProjectDirectory: async () => (project
        ? { directory: path.join(root, 'unrelated-project') }
        : { directory: null, error: 'Directory parameter or active project is required' }),
      openchamberUserConfigRoot: config, managedChatsRoot: rawChats,
    });
    return { getRoute, canonicalHome, canonicalChats, rawChats, reportedHome, config };
  };

  for (const relocated of [false, true]) {
    it(`returns canonical paths before the ${relocated ? 'relocated' : 'default'} root exists and permits its lifecycle`, async context => {
      const { getRoute, canonicalHome, canonicalChats, rawChats, reportedHome } = await setup(context, { relocated });
      const home = createMockResponse();
      await getRoute('GET', '/api/fs/home')({}, home);
      expect(home.body).toEqual({
        home: reportedHome, chatsRoot: rawChats,
        canonicalChatsRoot: canonicalChats,
        canonicalLegacyChatsRoot: path.join(canonicalHome, '.config/openchamber/chats'),
      });
      await expect(nativeFs.stat(canonicalChats)).rejects.toMatchObject({ code: 'ENOENT' });

      const directory = path.join(home.body.canonicalChatsRoot, 'day/session-a');
      const created = createMockResponse();
      await getRoute('POST', '/api/fs/mkdir')({ body: { path: directory } }, created);
      expect(created.statusCode).toBe(200);
      expect(await nativeFs.realpath(directory)).toBe(directory);
      const deleted = createMockResponse();
      await getRoute('POST', '/api/fs/delete')({ body: { path: directory } }, deleted);
      expect(deleted.statusCode).toBe(200);
      await expect(nativeFs.stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });

      const legacy = createMockResponse();
      await getRoute('POST', '/api/fs/mkdir')({ body: { path: path.join(rawChats, 'legacy-session') } }, legacy);
      expect(legacy.statusCode).toBe(200);
      expect((await nativeFs.stat(path.join(canonicalChats, 'legacy-session'))).isDirectory()).toBe(true);
    });
  }

  it('with no project, writes inside the canonical chats root and the old chats root, and nowhere else', async context => {
    const { getRoute, canonicalChats, config } = await setup(context, { relocated: true, project: false });
    const mkdir = getRoute('POST', '/api/fs/mkdir');
    const write = getRoute('POST', '/api/fs/write');

    const chat = path.join(canonicalChats, 'day/session-a');
    const created = createMockResponse();
    await mkdir({ body: { path: chat } }, created);
    expect(created.statusCode).toBe(200);
    const written = createMockResponse();
    await write({ body: { path: path.join(chat, 'notes.md'), content: 'hi' } }, written);
    expect(written.statusCode).toBe(200);
    expect(await nativeFs.readFile(path.join(chat, 'notes.md'), 'utf8')).toBe('hi');

    const oldChat = path.join(config, 'chats/day/session-b');
    const oldCreated = createMockResponse();
    await mkdir({ body: { path: oldChat } }, oldCreated);
    expect(oldCreated.statusCode).toBe(200);

    const outside = createMockResponse();
    await write({ body: { path: path.join(config, 'settings.json'), content: '{}' } }, outside);
    expect(outside.statusCode).toBe(400);
    expect(outside.body).toEqual({ error: 'Directory parameter or active project is required' });
  });

  describe('with the active project above a linked chats root', () => {
    const setupLinkedChats = async (context) => {
      const root = await nativeFs.realpath(await nativeFs.mkdtemp(path.join(tmpdir(), 'oc-linked-chats-')));
      context.onTestFinished(() => nativeFs.rm(root, { recursive: true, force: true }));
      const project = path.join(root, 'home');
      const config = path.join(project, '.config/openchamber');
      const realChats = path.join(root, 'other-drive/chats');
      const outside = path.join(root, 'outside');
      for (const directory of [config, realChats, outside]) await nativeFs.mkdir(directory, { recursive: true });
      const chats = path.join(config, 'chats');
      await nativeFs.symlink(realChats, chats, 'junction');
      const { app, getRoute } = createRouteRegistry();
      registerFsRoutes(app, {
        os: { homedir: () => project }, path, fsPromises: nativeFs,
        normalizeDirectoryPath: value => value,
        resolveProjectDirectory: async () => ({ directory: project }),
        openchamberUserConfigRoot: config, managedChatsRoot: chats,
      });
      const post = async (route, body) => {
        const response = createMockResponse();
        await getRoute('POST', route)({ body }, response);
        return response;
      };
      return { post, project, config, chats, realChats, outside };
    };

    it('creates and cleans up the first session folder of a day at the real chats location', async context => {
      const { post, chats, realChats } = await setupLinkedChats(context);
      const directory = path.join(chats, '2026-11-25/session-a');
      const created = await post('/api/fs/mkdir', { path: directory });
      expect(created.statusCode).toBe(200);
      expect(created.body.path).toBe(directory);
      expect(await nativeFs.realpath(directory)).toBe(path.join(realChats, '2026-11-25/session-a'));

      const deleted = await post('/api/fs/delete', { path: directory });
      expect(deleted.statusCode).toBe(200);
      expect(await nativeFs.readdir(path.join(realChats, '2026-11-25'))).toEqual([]);
    });

    it('refuses a session folder whose day folder links outside the chats root', async context => {
      const { post, chats, realChats, outside } = await setupLinkedChats(context);
      await nativeFs.symlink(outside, path.join(realChats, '2026-11-25'), 'junction');
      await nativeFs.mkdir(path.join(outside, 'session-kept'));

      const created = await post('/api/fs/mkdir', { path: path.join(chats, '2026-11-25/session-a') });
      const deleted = await post('/api/fs/delete', { path: path.join(chats, '2026-11-25/session-kept') });

      expect(created.statusCode).toBe(403);
      expect(deleted.statusCode).toBe(403);
      expect(await nativeFs.readdir(outside)).toEqual(['session-kept']);
    });

    it('keeps allowing a day folder that links elsewhere inside the project', async context => {
      const { post, project, chats, realChats } = await setupLinkedChats(context);
      const archive = path.join(project, 'archive');
      await nativeFs.mkdir(archive);
      await nativeFs.symlink(archive, path.join(realChats, '2026-11-25'), 'junction');
      await nativeFs.writeFile(path.join(archive, 'session-notes.md'), 'hi');

      const created = await post('/api/fs/mkdir', { path: path.join(chats, '2026-11-25/session-a') });
      const deleted = await post('/api/fs/delete', { path: path.join(chats, '2026-11-25/session-notes.md') });

      expect(created.statusCode).toBe(200);
      expect(deleted.statusCode).toBe(200);
      expect(await nativeFs.readdir(archive)).toEqual(['session-a']);
    });

    it('keeps the project as the base for other folders and moves', async context => {
      const { post, project, config, chats, realChats } = await setupLinkedChats(context);
      await nativeFs.mkdir(path.join(realChats, 'notes'));
      await nativeFs.mkdir(path.join(realChats, '2026-11-25/session-a/src'), { recursive: true });
      for (const target of ['notes', '2026-11-25/session-a/src']) {
        expect((await post('/api/fs/delete', { path: path.join(chats, target) })).statusCode).toBe(403);
      }

      await nativeFs.writeFile(path.join(project, 'note.md'), 'hi');
      const moved = await post('/api/fs/rename', {
        oldPath: path.join(project, 'note.md'), newPath: path.join(config, 'note.md'),
      });
      expect(moved.statusCode).toBe(200);
      expect(await nativeFs.readFile(path.join(config, 'note.md'), 'utf8')).toBe('hi');
    });
  });

  it('reports on-disk home casing on a case-insensitive macOS volume', { skip: process.platform !== 'darwin' }, async context => {
    const { getRoute, canonicalChats, rawChats, reportedHome } = await setup(context, { caseAlias: true });
    const response = createMockResponse();
    await getRoute('GET', '/api/fs/home')({}, response);
    expect(response.body).toEqual({
      home: reportedHome, chatsRoot: rawChats,
      canonicalChatsRoot: canonicalChats, canonicalLegacyChatsRoot: canonicalChats,
    });
  });
});

describe('fs html preview grants', () => {
  const files = new Map([
    ['/workspace/site/index.html', '<img src="logo.png">'],
    ['/workspace/site/logo.png', 'png'],
    ['/workspace/site/clip.mp4', '0123456789'],
    ['/workspace/data.json', '{}'],
    ['/home/user/.config/openchamber/projects/p1/canvases/c1/index.html', '<h1>canvas</h1>'],
    ['/home/user/.config/openchamber/projects/p1/canvases/c1/data.json', '[]'],
    ['/home/user/.config/openchamber/guest-auth.json', '{"token":"secret"}'],
    ['/home/user/.config/openchamber/jwt-secret', 'fixture'],
    ['/tmp/mockup/index.html', '<h1>mockup</h1>'],
  ]);

  const register = () => {
    const routes = [];
    const app = {
      get: (routePath, handler) => routes.push({ method: 'GET', routePath, handler }),
      post: (routePath, handler) => routes.push({ method: 'POST', routePath, handler }),
    };
    let uuid = 0;
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path: path.posix,
      fsPromises: {
        realpath: async (targetPath) => targetPath === '/workspace/site/link'
          ? '/home/user/.config/openchamber/jwt-secret' : targetPath,
        stat: async (targetPath) => {
          if (!files.has(targetPath)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
          return { isFile: () => true, size: files.get(targetPath).length };
        },
        readFile: async (targetPath) => Buffer.from(files.get(targetPath)),
        open: async (targetPath) => openBytes(Buffer.from(files.get(targetPath)))(),
      },
      spawn: vi.fn(),
      crypto: { randomUUID: () => `grant-${++uuid}` },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: '/workspace' }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config/openchamber',
    });
    const mintHandler = routes.find((route) => route.method === 'POST' && route.routePath === '/api/fs/preview').handler;
    const serveRoute = routes.find((route) => route.method === 'GET' && route.routePath instanceof RegExp && route.routePath.test('/api/fs/preview/g/x'));
    const mint = async (pagePath, query = {}) => {
      const res = createMockResponse();
      await mintHandler({ body: { path: pagePath }, query }, res);
      return res;
    };
    const serve = async (url, query = {}, headers = {}) => {
      const match = url.match(serveRoute.routePath);
      const response = createStreamingResponse();
      await serveRoute.handler({ params: { 0: decodeURIComponent(match[1]), 1: decodeURIComponent(match[2]) }, query, headers }, response.res);
      await response.finished;
      return response;
    };
    return { mint, serve };
  };

  it('seeks within a sandboxed preview without serving partial HTML or granting access outside the root', async () => {
    const { mint, serve } = register();
    const { grant } = (await mint('/workspace/site/index.html')).body;
    const read = (name, range) => serve(`/api/fs/preview/${grant}/workspace/site/${name}`, {}, { range });
    const clip = await read('clip.mp4', 'bytes=2-5');
    expect(clip.statusCode).toBe(206);
    expect(clip.body).toBe('2345');
    expect(clip.getHeader('content-length')).toBe('4');
    expect(clip.getHeader('content-range')).toBe('bytes 2-5/10');
    expect(clip.getHeader('accept-ranges')).toBe('bytes');
    expect(clip.getHeader('content-security-policy')).toMatch(/^sandbox allow-scripts /);
    expect(clip.getHeader('access-control-allow-origin')).toBe('null');
    const invalid = await read('clip.mp4', 'bytes=10-');
    expect(invalid.statusCode).toBe(416);
    expect(invalid.getHeader('content-range')).toBe('bytes */10');
    expect(invalid.body).toBe('');
    expect((await read('link', 'bytes=0-')).statusCode).toBe(403);
    const page = await read('index.html', 'bytes=0-1');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<script data-openchamber-preview-bridge>');
  });

  it('serves a project page and its neighbours sandboxed, readable from script only inside the project', async () => {
    const { mint, serve } = register();
    const minted = await mint('/workspace/site/index.html');
    expect(minted.statusCode).toBe(200);
    const { grant } = minted.body;

    const page = await serve(`/api/fs/preview/${grant}/workspace/site/index.html`);
    expect(page.statusCode).toBe(200);
    expect(page.getHeader('content-security-policy')).toMatch(/^sandbox allow-scripts /);
    expect(page.getHeader('content-security-policy')).not.toContain('allow-same-origin');
    expect(page.getHeader('x-content-type-options')).toBe('nosniff');
    expect(page.getHeader('access-control-allow-origin')).toBe('null');
    // HTML carries the Files view's annotation bridge; other files are served as they are.
    expect(page.body.toString()).toContain('<script data-openchamber-preview-bridge>');

    const sibling = await serve(`/api/fs/preview/${grant}/workspace/data.json`);
    expect(sibling.statusCode).toBe(200);
    expect(sibling.body.toString()).toBe('{}');
    expect(sibling.getHeader('access-control-allow-origin')).toBe('null');

    for (const target of ['home/user/.config/openchamber/guest-auth.json', 'home/user/.config/openchamber/jwt-secret', 'workspace/site/link']) {
      const denied = await serve(`/api/fs/preview/${grant}/${target}`);
      expect(denied.statusCode).toBe(403);
      expect(denied.getHeader('access-control-allow-origin')).toBeUndefined();
    }
  });

  it('limits a page inside the OpenChamber folder to reading its own folder', async () => {
    const { mint, serve } = register();
    const { grant } = (await mint('/home/user/.config/openchamber/projects/p1/canvases/c1/index.html')).body;

    const data = await serve(`/api/fs/preview/${grant}/home/user/.config/openchamber/projects/p1/canvases/c1/data.json`);
    expect(data.statusCode).toBe(200);
    expect(data.getHeader('access-control-allow-origin')).toBe('null');

    const secret = await serve(`/api/fs/preview/${grant}/home/user/.config/openchamber/guest-auth.json`);
    expect(secret.statusCode).toBe(403);
    expect(secret.getHeader('access-control-allow-origin')).toBeUndefined();

    // Inline preview reads enforce readRoot server-side so secret bytes never enter data: URLs.
    const inlineData = await serve(`/api/fs/preview/${grant}/home/user/.config/openchamber/projects/p1/canvases/c1/data.json`, { inline: '1' });
    expect(inlineData.statusCode).toBe(200);
    const inlineSecret = await serve(`/api/fs/preview/${grant}/home/user/.config/openchamber/guest-auth.json`, { inline: '1' });
    expect(inlineSecret.statusCode).toBe(403);
  });

  it('refuses unknown grants and files outside the workspace', async () => {
    const { mint, serve } = register();
    expect((await serve('/api/fs/preview/forged/workspace/site/index.html')).statusCode).toBe(403);

    const { grant } = (await mint('/workspace/site/index.html')).body;
    expect((await serve(`/api/fs/preview/${grant}/etc/passwd`)).statusCode).toBe(403);
    expect((await mint('/etc/passwd')).statusCode).toBe(400);
  });

  it('previews a page outside the project, readable from script only inside its own folder', async () => {
    const { mint, serve } = register();
    const minted = await mint('/tmp/mockup/index.html', { allowOutsideWorkspace: 'true' });
    expect(minted.statusCode).toBe(200);
    const { grant } = minted.body;

    const page = await serve(`/api/fs/preview/${grant}/tmp/mockup/index.html`);
    expect(page.statusCode).toBe(200);
    expect(page.getHeader('access-control-allow-origin')).toBe('null');

    expect((await serve(`/api/fs/preview/${grant}/workspace/data.json`)).statusCode).toBe(403);
  });
});

describe('GET /api/fs/find-by-name', () => {
  let repo;
  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'oc-find-by-name-'));
    execFileSync('git', ['init', '-q'], { cwd: repo });
    await mkdir(path.join(repo, 'src', 'chat'), { recursive: true });
    await mkdir(path.join(repo, 'lib'), { recursive: true });
    await nativeFs.writeFile(path.join(repo, 'src', 'chat', 'Renderer.tsx'), 'x');
    await nativeFs.writeFile(path.join(repo, 'lib', 'util.ts'), 'x');
    await nativeFs.writeFile(path.join(repo, 'src', 'util.ts'), 'x');
    await nativeFs.writeFile(path.join(repo, 'README.md'), 'x');
    execFileSync('git', ['add', 'src/chat/Renderer.tsx', 'lib/util.ts'], { cwd: repo });
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it('finds tracked and untracked files by name anywhere in the workspace', async () => {
    const { spawn } = await import('node:child_process');
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path,
      fsPromises: nativeFs,
      spawn,
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: repo }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    const route = getRoute('GET', '/api/fs/find-by-name');
    const ask = async (name) => {
      const res = createMockResponse();
      await route({ query: { name }, headers: {} }, res);
      return res;
    };

    expect((await ask('Renderer.tsx')).body).toEqual({ paths: [path.join(repo, 'src/chat/Renderer.tsx')] });
    expect((await ask('util.ts')).body.paths.sort()).toEqual([path.join(repo, 'lib/util.ts'), path.join(repo, 'src/util.ts')].sort());
    expect((await ask('README.md')).body).toEqual({ paths: [path.join(repo, 'README.md')] });
    expect((await ask('Missing.ts')).body).toEqual({ paths: [] });
    for (const bad of ['*.ts', '', '..', '/etc/passwd', '../outside/util.ts', 'src//util.ts', './util.ts', 'C:/util.ts', 'src/']) {
      expect((await ask(bad)).statusCode, bad).toBe(400);
    }
  });

  const lookup = async (name, query = {}) => {
    const { spawn } = await import('node:child_process');
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path,
      fsPromises: nativeFs,
      spawn,
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: repo }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    const res = createMockResponse();
    await getRoute('GET', '/api/fs/find-by-name')({ query: { name, ...query }, headers: {} }, res);
    return res.body;
  };

  it('reports a folder git cannot list as a failure, not as no match', async () => {
    await rm(path.join(repo, '.git'), { recursive: true, force: true });
    expect(await lookup('README.md')).toEqual({ error: 'Could not list the workspace files' });
  });

  it('leaves deleted tracked files out of a live lookup only', async () => {
    execFileSync('git', ['add', '-A'], { cwd: repo });
    await rm(path.join(repo, 'lib/util.ts'));
    expect((await lookup('util.ts')).paths).toHaveLength(2);
    expect(await lookup('util.ts', { live: 'true' })).toEqual({ paths: [path.join(repo, 'src/util.ts')] });
  });

  it('resolves a relative path suffix the way an agent writes it', async () => {
    expect(await lookup('src/util.ts')).toEqual({ paths: [path.join(repo, 'src/util.ts')] });
    expect(await lookup('chat/Renderer.tsx')).toEqual({ paths: [path.join(repo, 'src/chat/Renderer.tsx')] });
  });

  it('keeps a trailing space as part of the file name', async () => {
    expect(await lookup('chat/Renderer.tsx ')).toEqual({ paths: [] });
    await nativeFs.writeFile(path.join(repo, 'src', 'chat', 'Renderer.tsx '), 'x');
    expect(await lookup('chat/Renderer.tsx ')).toEqual({ paths: [path.join(repo, 'src/chat/Renderer.tsx ')] });
    expect(await lookup('chat/Renderer.tsx')).toEqual({ paths: [path.join(repo, 'src/chat/Renderer.tsx')] });
  });

  it('counts a conflicted file once, also toward the limit of 20 matches', async () => {
    const blob = execFileSync('git', ['hash-object', '-w', 'README.md'], { cwd: repo }).toString().trim();
    const names = Array.from({ length: 21 }, (_, index) => `many/${String(index).padStart(2, '0')}/same.ts`);
    const stages = (file) => [1, 2, 3].map((stage) => `100644 ${blob} ${stage}\t${file}\n`).join('');
    execFileSync('git', ['update-index', '--index-info'], { cwd: repo, input: [...names, 'merge/conflict.ts'].map(stages).join('') });

    expect(await lookup('conflict.ts')).toEqual({ paths: [path.join(repo, 'merge/conflict.ts')] });
    expect((await lookup('same.ts')).paths).toEqual(names.slice(0, 20).map((name) => path.join(repo, name)));
  });
});

describe('GET /api/fs/list with gitignored files hidden', () => {
  it('leaves out ignored files whose names git reads as a pattern or quotes, also with pathspec settings inherited', async () => {
    const repo = await mkdtemp(path.join(tmpdir(), 'oc-file-list-route-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: repo });
      await nativeFs.writeFile(path.join(repo, '.gitignore'), 'page*.ts\n*.log\n');
      for (const name of ['page1.ts', 'page[1].ts', 'é.log', 'visible.txt']) await nativeFs.writeFile(path.join(repo, name), '');
      execFileSync('git', ['add', '-f', '.gitignore', 'page1.ts'], { cwd: repo });
      for (const name of ['Git_Glob_Pathspecs', 'GIT_ICASE_PATHSPECS']) vi.stubEnv(name, '1');
      const { app, getRoute } = createRouteRegistry();
      registerFsRoutes(app, {
        os: { homedir: () => '/home/user' }, path, fsPromises: nativeFs,
        crypto: { randomUUID: () => 'job-0' }, normalizeDirectoryPath: (p) => p,
        resolveProjectDirectory: async () => ({ directory: repo }),
        buildAugmentedPath: () => '/usr/bin', resolveGitBinaryForSpawn: () => 'git',
        openchamberUserConfigRoot: '/home/user/.config',
      });
      const response = createMockResponse();
      await getRoute('GET', '/api/fs/list')({ query: { path: repo, respectGitignore: 'true' } }, response);
      expect(response.body.entries.map((entry) => entry.name).sort()).toEqual(['.git', '.gitignore', 'page1.ts', 'visible.txt']);
    } finally {
      vi.unstubAllEnvs();
      await rm(repo, { recursive: true, force: true });
    }
  });

  it('leaves out a file below an ignored folder that a sparse checkout keeps only in the index', async () => {
    const repo = await mkdtemp(path.join(tmpdir(), 'oc-file-list-route-'));
    try {
      const git = (...args) => execFileSync('git', args, { cwd: repo });
      git('init', '-q');
      await nativeFs.mkdir(path.join(repo, 'out/hidden'), { recursive: true });
      await nativeFs.writeFile(path.join(repo, 'out/.gitignore'), 'hidden/\n');
      await nativeFs.writeFile(path.join(repo, 'out/hidden/file1.env'), '');
      git('add', '-f', 'out');
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
      git('sparse-checkout', 'set', '--no-cone', '/*', '!/out/');
      await nativeFs.mkdir(path.join(repo, 'out/hidden'), { recursive: true });
      for (const name of ['file1.env', 'file[1].env']) await nativeFs.writeFile(path.join(repo, 'out/hidden', name), '');
      const { app, getRoute } = createRouteRegistry();
      registerFsRoutes(app, {
        os: { homedir: () => '/home/user' }, path, fsPromises: nativeFs,
        crypto: { randomUUID: () => 'job-0' }, normalizeDirectoryPath: (p) => p,
        resolveProjectDirectory: async () => ({ directory: repo }),
        buildAugmentedPath: () => '/usr/bin', resolveGitBinaryForSpawn: () => 'git',
        openchamberUserConfigRoot: '/home/user/.config',
      });
      const response = createMockResponse();
      await getRoute('GET', '/api/fs/list')({ query: { path: path.join(repo, 'out/hidden'), respectGitignore: 'true' } }, response);
      expect(response.body.entries.map((entry) => entry.name)).toEqual(['file1.env']);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});

describe('GET /api/fs/search', () => {
  let repo;
  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'oc-file-search-route-'));
    execFileSync('git', ['init', '-q'], { cwd: repo });
    await mkdir(path.join(repo, 'build'));
    await nativeFs.writeFile(path.join(repo, 'build/needle.ts'), '');
    await nativeFs.writeFile(path.join(repo, '.needle.ts'), '');
    await nativeFs.writeFile(path.join(repo, 'needle.ts'), '');
    await nativeFs.writeFile(path.join(repo, '.gitignore'), 'build/\n');
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  const register = async (overrides = {}) => {
    const { spawn } = await import('node:child_process');
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' }, path, fsPromises: nativeFs, spawn,
      crypto: { randomUUID: () => 'job-0' }, normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: repo }),
      buildAugmentedPath: () => '/usr/bin', resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
      ...overrides,
    });
    return async (query) => {
      const response = createMockResponse();
      await getRoute('GET', '/api/fs/search')({ query, headers: {} }, response);
      return response;
    };
  };

  it('honors both toggles including gitignored build directories', async () => {
    const ask = await register();
    expect((await ask({ query: 'needle' })).body.files.map((file) => file.relativePath)).toEqual(['needle.ts']);
    expect((await ask({ query: 'needle', includeHidden: 'true' })).body.files.map((file) => file.relativePath).sort())
      .toEqual(['.needle.ts', 'needle.ts']);
    const expanded = await ask({ query: 'needle', respectGitignore: 'false' });
    expect(expanded.body.files.map((file) => file.relativePath).sort()).toEqual(['build/needle.ts', 'needle.ts']);
    expect(expanded.getHeader('cache-control')).toBe('no-store');
    expect((await ask({ query: 'needle', includeHidden: 'true', respectGitignore: 'false', limit: '1' })).body.files).toHaveLength(1);
  });

  it('stops the walk and sends nothing once the client closes the response', async () => {
    let reads = 0;
    let closeResponse;
    const fsPromises = {
      ...nativeFs,
      stat: nativeFs.stat,
      realpath: nativeFs.realpath,
      readdir: async (...args) => {
        reads += 1;
        closeResponse();
        return nativeFs.readdir(...args);
      },
    };
    await nativeFs.mkdir(path.join(repo, 'src/deep'), { recursive: true });
    const { app, getRoute } = createRouteRegistry();
    const { spawn } = await import('node:child_process');
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' }, path, fsPromises, spawn,
      crypto: { randomUUID: () => 'job-0' }, normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: repo }),
      buildAugmentedPath: () => '/usr/bin', resolveGitBinaryForSpawn: () => 'git',
      openchamberUserConfigRoot: '/home/user/.config',
    });
    const response = createMockResponse();
    response.on = (event, listener) => {
      if (event === 'close') closeResponse = listener;
      return response;
    };
    await getRoute('GET', '/api/fs/search')({ query: { query: 'needle', respectGitignore: 'false' }, headers: {} }, response);
    expect(reads).toBe(1);
    expect(response.body).toBeNull();

    // Already gone before the route got this far: no walk at all.
    reads = 0;
    const gone = createMockResponse();
    gone.destroyed = true;
    await getRoute('GET', '/api/fs/search')({ query: { query: 'needle', respectGitignore: 'false' }, headers: {} }, gone);
    expect(reads).toBe(0);
    expect(gone.body).toBeNull();
  });

  it('returns paths under the requested symlink and reports missing directories', async () => {
    const link = `${repo}-link`;
    await nativeFs.symlink(repo, link);
    try {
      const ask = await register();
      const response = await ask({ directory: link, query: 'needle', respectGitignore: 'false' });
      expect(response.body.files.every((file) => file.path.startsWith(`${link}${path.sep}`))).toBe(true);
      expect((await ask({ directory: path.join(repo, 'absent') })).statusCode).toBe(404);
    } finally {
      await rm(link, { force: true });
    }
  });

  it('reads Git ignores once per repository and preserves nested rules and tracked files', async () => {
    const { spawnGit } = await import('../git-process/index.js');
    const gitReads = [];
    const ask = await register({ startGit: (...args) => { gitReads.push(args[1][1]); return spawnGit(...args); } });
    for (let index = 0; index < 12; index++) {
      const directory = path.join(repo, `dir-${index}`);
      await mkdir(directory);
      await nativeFs.writeFile(path.join(directory, 'ordinary.txt'), '');
    }
    await mkdir(path.join(repo, 'src'));
    await nativeFs.writeFile(path.join(repo, 'src/.gitignore'), '*.ts\n!keep-needle.ts\n');
    await nativeFs.writeFile(path.join(repo, 'src/keep-needle.ts'), '');
    await nativeFs.writeFile(path.join(repo, 'src/drop-needle.ts'), '');
    await nativeFs.writeFile(path.join(repo, 'build/tracked-needle.ts'), '');
    execFileSync('git', ['add', '-f', 'build/tracked-needle.ts'], { cwd: repo });
    const nested = path.join(repo, 'nested');
    await mkdir(nested);
    execFileSync('git', ['init', '-q'], { cwd: nested });
    await nativeFs.writeFile(path.join(nested, '.gitignore'), '*.ts\n!keep-needle.ts\n');
    await nativeFs.writeFile(path.join(nested, 'keep-needle.ts'), '');
    await nativeFs.writeFile(path.join(nested, 'drop-needle.ts'), '');

    const files = (await ask({ query: 'needle', includeHidden: 'true' })).body.files;
    expect(files.map((file) => file.relativePath)).toEqual([
      'needle.ts', '.needle.ts', 'src/keep-needle.ts', 'nested/keep-needle.ts', 'build/tracked-needle.ts',
    ]);
    expect(gitReads.sort()).toEqual((await Promise.all([repo, nested].map((directory) => nativeFs.realpath(directory)))).sort());
  });

  it('refreshes ignore rules on the next query and isolates requested directories', async () => {
    const other = await mkdtemp(path.join(tmpdir(), 'oc-file-search-other-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: other });
      await nativeFs.writeFile(path.join(other, 'needle.ts'), '');
      const ask = await register();
      expect((await ask({ query: 'needle' })).body.files.map((file) => file.relativePath)).toEqual(['needle.ts']);
      await nativeFs.writeFile(path.join(repo, '.gitignore'), 'build/\nneedle.ts\n');
      expect((await ask({ query: 'needle' })).body.files).toEqual([]);
      expect((await ask({ directory: other, query: 'needle' })).body.files.map((file) => file.relativePath)).toEqual(['needle.ts']);
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it('respects an ignored search root while retaining tracked exceptions', async () => {
    const ask = await register();
    const query = { directory: path.join(repo, 'build'), query: 'needle' };
    expect((await ask(query)).body.files).toEqual([]);
    await nativeFs.writeFile(path.join(repo, 'build/other-needle.ts'), '');
    execFileSync('git', ['add', '-f', 'build/needle.ts'], { cwd: repo });
    expect((await ask(query)).body.files.map((file) => file.relativePath)).toEqual(['needle.ts']);
  });
});

describe('GET /api/fs/find-in-files', () => {
  let repo;
  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'oc-find-in-files-route-'));
    execFileSync('git', ['init', '-q'], { cwd: repo });
    await mkdir(path.join(repo, 'src'), { recursive: true });
    await nativeFs.writeFile(path.join(repo, 'src', 'a.ts'), 'first needle\nsecond needle\n');
    await nativeFs.writeFile(path.join(repo, 'ignored.log'), 'needle\n');
    await nativeFs.writeFile(path.join(repo, '.gitignore'), '*.log\n');
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  const register = async (overrides = {}) => {
    const { spawn } = await import('node:child_process');
    const { createRipgrepResolver } = await import('./ripgrep.js');
    const fs = await import('node:fs');
    const { app, getRoute } = createRouteRegistry();
    registerFsRoutes(app, {
      os: { homedir: () => '/home/user' },
      path,
      fsPromises: nativeFs,
      spawn,
      crypto: { randomUUID: () => 'job-0' },
      normalizeDirectoryPath: (p) => p,
      resolveProjectDirectory: async () => ({ directory: repo }),
      buildAugmentedPath: () => '/usr/bin',
      resolveGitBinaryForSpawn: () => 'git',
      resolveRipgrepBinary: createRipgrepResolver({ fs: fs.default, path }).resolveRipgrepBinary,
      openchamberUserConfigRoot: '/home/user/.config',
      ...overrides,
    });
    const route = getRoute('GET', '/api/fs/find-in-files');
    return async (query) => {
      const res = createMockResponse();
      await route({ query, headers: {} }, res);
      return res;
    };
  };

  it('answers matching lines with the stop reason', async () => {
    const ask = await register();
    const res = await ask({ query: 'needle' });
    expect(res.statusCode).toBe(200);
    expect(res.getHeader('cache-control')).toBe('no-store');
    expect(res.body.stopped).toBeNull();
    expect(res.body.matches.map((match) => [match.relativePath, match.line, match.text])).toEqual([
      ['src/a.ts', 1, 'first needle'],
      ['src/a.ts', 2, 'second needle'],
    ]);
    expect(res.body.matches[0]).toMatchObject({ path: path.join(repo, 'src/a.ts'), column: 7, ranges: [[6, 12]], cutStart: false });

    const limited = await ask({ query: 'needle', limit: '1' });
    expect(limited.body.stopped).toBe('limit');
    expect(limited.body.matches).toHaveLength(1);

    const unignored = await ask({ query: 'needle', respectGitignore: 'false' });
    expect(unignored.body.matches.map((match) => match.relativePath)).toContain('ignored.log');
  });

  it('builds result paths under the root the client asked for when it is a symlink', async () => {
    const link = `${repo}-link`;
    await nativeFs.symlink(repo, link, 'junction');
    try {
      const ask = await register({
        resolveProjectDirectory: async () => ({ directory: repo, requestedDirectory: link }),
      });
      const res = await ask({ query: 'first' });
      expect(res.body.matches.map((match) => match.path)).toEqual([path.join(link, 'src/a.ts')]);
    } finally {
      await rm(link, { force: true });
    }
  });

  it('rejects an empty query and an invalid regular expression', async () => {
    const ask = await register();
    expect((await ask({ query: '   ' })).statusCode).toBe(400);
    const invalid = await ask({ query: '(', regex: 'true' });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body).toEqual({ error: 'unclosed group', reason: 'invalid-pattern' });
  });

  it('answers 501 when no ripgrep can be found', async () => {
    const ask = await register({ resolveRipgrepBinary: async () => null });
    const res = await ask({ query: 'needle' });
    expect(res.statusCode).toBe(501);
    expect(res.body.reason).toBe('search-unavailable');
  });

  it('requires an active workspace', async () => {
    const ask = await register({ resolveProjectDirectory: async () => ({ directory: null, error: 'No workspace' }) });
    const res = await ask({ query: 'needle' });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('No workspace');
  });
});
