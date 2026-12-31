import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { OPENCODE_SERVER_ENTRY, readPinnedOpenCodeServerVersion, verifyOpenCodeServer } from './opencode-server-staging.mjs';
import { readBinaryArchitecture } from './binary-architecture.mjs';
import { resolveTargetArchitecture } from './target-architecture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronRoot = path.resolve(__dirname, '..');

const findPackagedServers = () => {
  const distDir = path.join(electronRoot, 'dist');
  if (!fs.existsSync(distDir)) return [];
  const found = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.name === 'opencode-server' && fs.existsSync(path.join(fullPath, OPENCODE_SERVER_ENTRY))) found.push(fullPath);
      else visit(fullPath);
    }
  };
  visit(distDir);
  return found;
};

const packagedExecutable = (serverDir) => {
  const resources = path.dirname(serverDir);
  if (process.platform === 'darwin') {
    const macos = path.join(path.dirname(resources), 'MacOS');
    const name = fs.existsSync(macos) ? fs.readdirSync(macos).find((file) => !file.startsWith('.')) : null;
    return name ? path.join(macos, name) : null;
  }
  const candidate = path.join(path.dirname(resources), process.platform === 'win32' ? 'OpenChamber.exe' : 'openchamber');
  return fs.existsSync(candidate) ? candidate : null;
};

const runtimeFor = (serverDir, arch) => {
  if (process.platform === 'linux') return process.execPath;
  if (arch === process.arch && path.basename(path.dirname(serverDir)) === 'libexec') {
    return path.join(serverDir, process.platform === 'win32' ? 'node.exe' : 'node');
  }
  const executable = packagedExecutable(serverDir);
  if (executable && arch === process.arch && readBinaryArchitecture(executable, process.platform) === process.arch) return executable;
  return process.execPath;
};

const verifyMacOSProcessProbe = async (directory, runtime) => {
  const helper = path.join(directory, 'opencode-process-probe');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-process-probe-'));
  const workers = [];
  const start = (binary, args, env = {}) => {
    const child = spawn(binary, args, { cwd: scratch, env, stdio: ['pipe', 'pipe', 'ignore'] });
    const closed = new Promise(resolve => child.once('close', resolve));
    const ready = once(child.stdout, 'data', { signal: AbortSignal.timeout(5_000) }).then(([data]) => data.toString());
    child.on('error', () => {});
    child.stdin.on('error', () => {});
    workers.push({ child, closed });
    return { child, ready, closed };
  };
  try {
    const worker = start(runtime, ['-e', `
      const net = require('node:net');
      const server = net.createServer().listen(0, '127.0.0.1', () => console.log(server.address().port));
    `], { ELECTRON_RUN_AS_NODE: '1', PROBE_FIXTURE: 'first line\nsecond=part' });
    const port = Number((await worker.ready).trim());
    const inspected = spawnSync(helper, ['worker', String(worker.child.pid), String(port)], { env: {}, timeout: 3000 });
    const prefix = `${fs.realpathSync(runtime)}\0${fs.realpathSync(scratch)}\0` + '1\0';
    if (inspected.status !== 0 || !inspected.stdout.subarray(0, Buffer.byteLength(prefix)).equals(Buffer.from(prefix))
      || !inspected.stdout.includes(Buffer.from('\0PROBE_FIXTURE=first line\nsecond=part\0'))) {
      throw new Error('macOS process probe did not read the fixture listener and environment');
    }

    const lock = path.join(scratch, 'registry.lock');
    const owner = start(process.execPath, ['-e', `
      const { spawn } = require('node:child_process');
      spawn(process.argv[1], ['lock', process.argv[2]], { stdio: ['pipe', 'inherit', 'ignore'] });
    `, helper, lock]);
    await owner.ready;
    const waiter = start(helper, ['lock', lock]);
    if (await Promise.race([waiter.ready.then(() => true), delay(200, false)])) {
      throw new Error('macOS process probe did not serialize registry access');
    }
    owner.child.kill('SIGKILL');
    await waiter.ready;
    waiter.child.stdin.end();
    if (await waiter.closed !== 0) throw new Error('macOS process probe did not release the registry lock');
  } finally {
    for (const { child } of workers) child.kill();
    await Promise.all(workers.map(({ closed }) => closed));
    fs.rmSync(scratch, { recursive: true, force: true });
  }
};

const main = async () => {
  const mode = process.argv[2];
  if (mode !== '--staged' && mode !== '--packaged') {
    console.error('Usage: node scripts/verify-opencode-server.mjs --staged|--packaged');
    process.exit(2);
  }
  const version = readPinnedOpenCodeServerVersion();
  const platform = process.platform;
  const arch = resolveTargetArchitecture().node;

  const dirs = mode === '--staged' ? [path.join(electronRoot, 'resources', 'opencode-server')] : findPackagedServers();
  if (dirs.length === 0) throw new Error('No packaged OpenCode server found under packages/electron/dist');
  for (const dir of dirs) {
    const runtime = mode === '--staged' ? process.execPath : runtimeFor(dir, arch);
    verifyOpenCodeServer(dir, { platform, arch, version, runtime });
    if (platform === 'darwin' && process.arch === arch) await verifyMacOSProcessProbe(dir, runtime);
    console.log(`[electron] verified bundled OpenCode server ${version} for ${platform}-${arch} (ran on ${path.basename(runtime)}): ${dir}`);
  }
};

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
