import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const run = promisify(execFile);
const oldArtifact = Buffer.from('old1keepold2');
const artifact = Buffer.from('new1keepnew2');
const blockMap = (first, last) => gzipSync(JSON.stringify({
  version: '2', files: [{ name: 'file', offset: 0, sizes: [4, 4, 4], checksums: [first, 'keep', last] }],
}));
const oldMap = blockMap('old1', 'old2');
const newMap = blockMap('new1', 'new2');
const sha512 = createHash('sha512').update(artifact).digest('base64');
const manifest = JSON.stringify({
  version: '2.0.0',
  files: [{ url: 'fixture-2.0.0.exe', size: artifact.length, sha512 }],
});
const parts = [
  '--fixture\r\nContent-Range: bytes 0-3/12\r\n\r\nnew1\r\n',
  '--fixture\r\nContent-Range: bytes 8-11/12\r\n\r\nnew2\r\n',
  '--fixture--\r\n',
];

async function download({ reset }) {
  const root = mkdtempSync(join(tmpdir(), 'openchamber-updater-range-'));
  const profile = join(root, 'profile');
  const cacheBase = process.platform === 'darwin' ? join(root, 'Library', 'Caches') : join(root, 'cache');
  const cachedInstaller = join(cacheBase, 'fixture-updater', 'installer.exe');
  const config = join(root, 'dev-app-update.yml');
  const requests = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    if (/^\/latest(?:-mac|-linux(?:-[\w]+)?)?\.yml$/.test(path)) return res.end(manifest);
    if (path === '/fixture-1.0.0.exe.blockmap') return res.end(oldMap);
    if (path === '/fixture-2.0.0.exe.blockmap') return res.end(newMap);
    if (path !== '/fixture-2.0.0.exe') {
      res.writeHead(404);
      return res.end();
    }
    const range = req.headers.range ?? null;
    requests.push(range);
    if (range === null) return res.end(artifact);
    if (range.replace(/\s/g, '') !== 'bytes=0-3,8-11') {
      res.writeHead(416);
      return res.end();
    }
    res.writeHead(206, {
      'content-type': 'multipart/byteranges; boundary=fixture',
      'content-length': Buffer.byteLength(parts.join('')),
    });
    if (reset) {
      const socket = res.socket;
      res.write(parts[0].slice(0, -4), () => socket.resetAndDestroy());
    } else {
      res.end(parts.join(''));
    }
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/`;
    mkdirSync(profile);
    mkdirSync(dirname(cachedInstaller), { recursive: true });
    writeFileSync(cachedInstaller, oldArtifact);
    writeFileSync(config, JSON.stringify({ provider: 'generic', url, updaterCacheDirName: 'fixture-updater' }));
    writeFileSync(join(root, 'package.json'), JSON.stringify({
      name: 'openchamber-updater-fixture', version: '1.0.0',
      main: fileURLToPath(new URL('./updater-differential-download.fixture.cjs', import.meta.url)),
    }));
    const electron = process.env.OPENCHAMBER_TEST_ELECTRON ?? require('electron');
    const electronArgs = ['--no-sandbox', '--disable-gpu', '--noerrdialogs', `--user-data-dir=${profile}`, root];
    const headlessLinux = process.platform === 'linux' && !process.env.DISPLAY;
    const result = await run(headlessLinux ? 'xvfb-run' : electron,
      headlessLinux ? ['-a', 'timeout', '--signal=KILL', '12s', electron, ...electronArgs] : electronArgs, {
        timeout: 20_000,
        killSignal: 'SIGKILL',
        env: {
          ...process.env,
          HOME: root, USERPROFILE: root, LOCALAPPDATA: cacheBase, XDG_CACHE_HOME: cacheBase,
          UPDATER_FIXTURE_URL: url, UPDATER_FIXTURE_CONFIG: config,
          UPDATER_FIXTURE_MODULE: require.resolve('electron-updater'),
        },
      }).catch((error) => {
      throw new Error(`Updater download failed after ${JSON.stringify(requests)}:\n${error.stdout ?? ''}${error.stderr ?? ''}`, { cause: error });
    });
    assert.match(result.stdout, new RegExp(`UPDATE_DOWNLOADED ${Buffer.from(artifact).toString('hex')}`));
    assert.deepEqual(requests.map((range) => range?.replace(/\s/g, '') ?? null),
      reset ? ['bytes=0-3,8-11', null] : ['bytes=0-3,8-11']);
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    rmSync(root, { recursive: true, force: true });
  }
}

test('a mid-body reset falls back to the full download and emits update-downloaded', () => download({ reset: true }));
test('a complete multipart response assembles both ranges without a full download', () => download({ reset: false }));
