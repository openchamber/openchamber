import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import files from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2]);
const reference = process.argv.includes('--reference');
const require = createRequire(path.join(root, 'package.json'));
const load = name => import(pathToFileURL(reference ? path.join(root, `lib/fs/${name}.js`)
  : require.resolve(`@openchamber/web/server/lib/fs/${name}.js`)));
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-'));
const home = path.join(dir, 'home');
const workspace = path.join(dir, 'project');
await Promise.all([fs.mkdir(home), fs.mkdir(workspace)]);
Object.assign(process.env, {
  HOME: home, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, SHELL: '/bin/sh',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_TERMINAL_PROMPT: '0',
});
const output = {};
const hash = value => createHash('sha256').update(value).digest('hex');
const file = path.join(workspace, 'note.txt');
try {
  const enc = await load('text-encoding');
  const write = await load('text-write');
  const { readTextFile } = await load('text-read');
  const writer = write.createTextFileWriter(fs);
  const table = [];
  for (let n = 0; n < 256; n++) {
    const bytes = Uint8Array.of(0, n, 0).subarray(1, 2);
    table.push([enc.detectTextEncoding(bytes), enc.decodeText(bytes, 'windows-1252'), enc.decodeDetectedText(bytes)]);
  }
  output.codec = hash(JSON.stringify(table));
  assert.equal(enc.detectTextEncoding(Buffer.from([0xe1, 0xe2, 0xe3])), 'unknown');
  assert.deepEqual(enc.encodeText('€šŸ', 'windows-1252'), Buffer.from([128, 154, 159]));
  assert.throws(() => enc.encodeText('', 'unknown'), enc.UnknownEncodingError);
  await writer.create(file);
  await assert.rejects(writer.create(file), write.FileExistsError);
  await writer.write(file, 'a€', 'windows-1252');
  await assert.rejects(writer.write(file, 'a€🦊'), error =>
    error instanceof enc.UnencodableCharacterError && error.character === '🦊' && error.encoding === 'windows-1252');
  await assert.rejects(writer.write(file, 'b', 'utf-8'), enc.EncodingChangedError);
  output.read = await readTextFile(fs, file, 2);
  await fs.writeFile(file, '\uFEFFinitial');
  await Promise.all([writer.write(file, 'first'), writer.write(file, 'last')]);
  assert.equal(await fs.readFile(file, 'utf8'), '\uFEFFlast');
  const link = path.join(workspace, 'link');
  await fs.symlink(path.join(home, 'missing'), link);
  await assert.rejects(writer.write(link, 'no'), write.DanglingLinkError);
  await fs.unlink(link);
  const external = path.join(home, 'other');
  await fs.writeFile(external, 'outside');
  await fs.symlink(external, link);
  const scope = await load('workspace-target');
  const deps = { fsPromises: fs, path, os };
  const target = { base: workspace, resolved: link };
  assert.equal(await scope.containedPath(target, deps), link);
  assert.equal(await scope.containedWritePath(target, deps), null);
  assert.equal(scope.isPathWithinRoot('/other', workspace, path, os), false);
  const session = path.join(home, '2026-01-30/session-a');
  assert.equal(await scope.containedMkdirPath({ ...target, resolved: session }, [home], deps), session);
  assert.equal(await scope.containedPathOrChatFolder({ ...target, resolved: session + '/child' }, [home], deps), null);
  await fs.unlink(link);
  const grants = await load('outside-file-grants');
  const grant = await grants.mintOutsideFileGrant(external);
  assert.equal(grants.isOutsideFileGranted(grant.outsideFileGrant, file), false);
  assert.equal((await load('outside-file-grants')).isOutsideFileGranted(grant.outsideFileGrant, external), true);
  await assert.rejects(grants.mintOutsideFileGrant(home), /require a file path/);
  const foreign = await load('foreign-server');
  const folders = foreign.knownFoldersReader({}, async () => ({ projects: [{ path: workspace }, null, {}] }));
  assert.deepEqual(await folders(), [home, workspace]);
  const guard = foreign.createForeignServerRefusal({
    path: path.win32, normalizeDirectoryPath: value => value, readKnownFolders: async () => ['\\\\known\\one'],
    canonicalFolder: async value => value,
  });
  const res = { status(n) { this.code = n; return this; }, json(value) { return value; } };
  const request = name => guard({ path: '/fs/raw', get: () => undefined, query: { path: `\\\\${name}\\share\\a` } }, res, () => 'next');
  assert.equal(await request('known'), 'next');
  output.foreign = await request('other');
  assert.equal(res.code, 400);
  const { injectPreviewBridge } = await load('preview-bridge');
  const utf16 = Buffer.from([255, 254, 0, 0]);
  assert.equal(injectPreviewBridge(utf16), utf16);
  output.bridge = hash(injectPreviewBridge(Buffer.from('<html><HEAD id="x">a')));
  const { setPreviewHeaders, setRawFileHeaders } = await load('file-response-headers');
  function headers() {
    const result = { 'Content-Security-Policy': 'default-src none' };
    return { result, getHeader(key) { return result[key]; }, setHeader(key, value) { result[key] = value; } };
  }
  const raw = headers(), preview = headers();
  setPreviewHeaders(preview);
  setRawFileHeaders(raw, 'text/html', 'a"é\n.html', false);
  output.headers = [raw.result, preview.result];
  const { folderWatchHarness } = await load('folder-watch-test-helpers');
  const { createFolderChangeWatch } = await load('folder-change-watch');
  const harness = folderWatchHarness();
  let version = 'a', notifications = 0;
  const watch = createFolderChangeWatch({ root: workspace, ...harness, pollMs: 1,
    fingerprint: async () => version, onChange: () => { notifications++; } });
  await watch.ready;
  version = 'b';
  harness.watchers[0].signal();
  await harness.advance(1);
  assert.equal(notifications, 0);
  await harness.advance(1);
  assert.equal(notifications, 1);
  watch.stop();
  assert.equal(harness.jobs.size, 0);
  assert(harness.watchers.every(w => w.closed));
  const { createExecJobStore } = await load('exec-jobs');
  const jobs = createExecJobStore();
  for (let i = 0; i < 64; i++) jobs.complete(String(i), []);
  assert(jobs.get('0'));
  jobs.complete('64', []);
  assert.equal(jobs.get('1'), undefined);
  assert(jobs.get('0'));
  const exec = await load('exec-command');
  const command = (command, timeout = 3000) => exec.runCommandInDirectory({
    command, spawn, shell: '/bin/sh', shellFlag: '-c', execEnv: { PATH: process.env.PATH },
    resolvedCwd: workspace, commandTimeoutMs: timeout, maxOutputBytes: 4,
  });
  output.child = await command('printf abcdef');
  assert.equal(output.child.stdout, 'abcd');
  assert.equal(output.child.outputTruncated, true);
  assert.match((await command('exec sleep 5', 50)).error, /timed out/);
  const kills = [];
  await exec.killCommandTree({ pid: 987, kill() { assert.fail(); } }, spawn, { platform: 'linux', kill: (...args) => kills.push(args) });
  assert.deepEqual(kills, [[-987, 'SIGKILL']]);
  const { createRipgrepResolver } = await load('ripgrep');
  const { resolveRipgrepBinary } = createRipgrepResolver({ fs: files, path, loadPackagedBinaryPath: async () => '/missing/rg' });
  assert.ok(await resolveRipgrepBinary());
  const { createContentSearchRuntime } = await load('content-search');
  const runtime = createContentSearchRuntime({ path, spawn, resolveRipgrepBinary });
  await fs.writeFile(file, '  🦊 sample\nanother sample\n');
  const options = { query: 'sample', regex: false, limit: 1 };
  const search = await runtime.searchFileContents(workspace, options);
  assert.equal(search.stopped, 'limit');
  assert.equal(search.matches[0].column, 6);
  output.search = search;
  assert.equal((await runtime.searchFileContents(workspace, { query: '[', regex: true })).status, 'invalid-pattern');
  const controller = new AbortController();
  const cancelled = createContentSearchRuntime({
    path, resolveRipgrepBinary, spawn() {
      const child = spawn('/bin/sh', ['-c', 'exec sleep 5'], { stdio: ['ignore', 'pipe', 'pipe'] });
      child.once('spawn', () => controller.abort());
      return child;
    },
  });
  assert.deepEqual(await cancelled.searchFileContents(workspace, { ...options, signal: controller.signal }), { status: 'aborted' });
  const { createWorkspaceFileNameIndex } = await load('workspace-file-names');
  execFileSync('git', ['init', '-q', workspace]);
  const index = createWorkspaceFileNameIndex({ spawn, resolveGitBinary: () => 'git' });
  assert.deepEqual(await index.find(workspace, 'note.txt'), [file]);
  const moved = path.join(workspace, 'nested');
  await fs.mkdir(moved);
  await fs.rename(file, path.join(moved, 'note.txt'));
  assert.deepEqual(await index.findLive(workspace, 'note.txt'), [path.join(moved, 'note.txt')]);
  await fs.rename(path.join(moved, 'note.txt'), file);
  execFileSync('git', ['init', '-q', moved]);
  const { findGitDirectories } = await load('git-directories');
  output.repos = await findGitDirectories({ rootPath: workspace, ...deps, readIgnoredFolders: async () => new Set() });
  assert.deepEqual(output.repos.repositories, [moved]);
  const marker = new Error('injected');
  await assert.rejects(findGitDirectories({ rootPath: workspace, path, fsPromises: { async realpath() { throw marker; } } }), error => error === marker);
  const handlers = new Map();
  const app = {
    get(route, fn) { handlers.set(`GET ${route}`, fn); },
    post(route, fn) { handlers.set(`POST ${route}`, fn); },
  };
  const { registerFsRoutes } = await load('routes');
  registerFsRoutes(app, {
    ...deps, spawn, crypto: { randomUUID: () => 'id' }, normalizeDirectoryPath: v => v, buildAugmentedPath: () => process.env.PATH,
    openchamberUserConfigRoot: home, openCodeSharesFilesystem: () => true, resolveProjectDirectory: async () => ({ directory: workspace }),
    resolveGitBinaryForSpawn: () => 'git', resolveRipgrepBinary,
  });
  output.routes = [...handlers.keys()];
  assert.equal(handlers.size, 26);
  async function send(name, body = {}, query = {}, extra = {}) {
    const req = Object.assign(Readable.from(extra.chunks || []), { body, query, params: {}, headers: {}, ...extra });
    const chunks = [];
    const response = Object.assign(new Writable({ write(chunk, _, done) { chunks.push(chunk); done(); } }), headers(), {
      statusCode: 200, status(n) { this.statusCode = n; return this; },
      json(value) { this.body = value; return this; }, send(value) { this.body = value; return this; }, type(mime) { this.mime = mime; return this; },
    });
    const fn = handlers.get(name.replace(' ', ' /api/fs/'));
    assert.ok(fn, name);
    const finish = name === 'GET raw' ? once(response, 'finish') : null;
    await fn(req, response);
    if (finish && response.statusCode === 206) await finish;
    return { code: response.statusCode, body: response.body, raw: Buffer.concat(chunks).toString(), headers: response.result };
  }
  output.range = await send('GET raw', {}, { path: file }, { headers: { range: 'bytes=6-12' } });
  assert.equal(output.range.code, 206);
  assert.equal(output.range.raw, ' sample');
  assert.equal((await send('GET read', {}, { path: file })).body, '  🦊 sample\nanother sample\n');
  assert.equal((await send('POST create', { path: file })).code, 409);
  assert.equal((await send('POST write', { path: file, content: 'changed' })).code, 200);
  const upload = path.join(workspace, 'upload');
  assert.equal((await send('POST upload', {}, { path: upload }, { headers: { 'content-type': 'application/octet-stream' }, chunks: ['x', 'y'] })).code, 200);
  assert.equal(await fs.readFile(upload, 'utf8'), 'xy');
  assert.equal((await send('POST delete', { path: upload })).code, 200);
  assert.equal((await send('POST reveal')).code, 400);
  assert.equal((await send('POST clone')).code, 409);
  assert.equal((await send('POST preview', { path: file })).body.grant, 'id');
  assert.equal((await send('GET find-by-name', {}, { name: 'note.txt' })).body.paths[0], file);
  output.exec = (await send('POST exec', { commands: ['printf abc', 'git rev-parse --show-toplevel'], cwd: workspace })).body;
  assert.equal(JSON.parse(output.exec).success, true);
  assert.equal((await send('GET exec/:jobId', {}, {}, { params: { jobId: 'id' } })).body, output.exec);
  await exec.stopActiveCommands();
  assert.equal((await command('exit 0')).error, 'Server is shutting down');
  console.log(JSON.stringify(output).replaceAll(dir, '$ROOT'));
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
