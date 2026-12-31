import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkCli } from '../check-cli.mjs';

assert.equal(process.platform, 'win32');
const [root, expectedClient] = process.argv.slice(2);
const os = JSON.parse(execFileSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
  ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_OperatingSystem | Select-Object ProductType, BuildNumber | ConvertTo-Json -Compress'],
  { encoding: 'utf8', timeout: 20000, windowsHide: true }));
const build = Number(os.BuildNumber);
const edition = os.ProductType === 1 ? (build >= 22000 ? '11' : '10') : 'server';
console.log(`Windows ${edition}, build ${build}, Node ${process.arch}`);
assert(build >= 17134, 'Embedded IPC requires Windows 10 1803 or newer');
if (expectedClient) {
  assert.equal(edition, expectedClient);
  assert.equal(process.arch, 'x64');
  assert.equal(process.env.PROCESSOR_ARCHITECTURE, 'AMD64');
  assert(!process.env.PROCESSOR_ARCHITEW6432);
}
const input = join(dirname(root), 'input');
const version = readFileSync(join(root, 'libexec/version'), 'utf8').trim();
const archives = new Map();
for (const row of readFileSync(join(input, 'npm.sha256'), 'utf8').trimEnd().split('\n')) {
  const [, digest, name] = /^([a-f0-9]{64})  \.\/(current|previous)\.tgz$/.exec(row) ?? [];
  assert.ok(name && !archives.has(name));
  const archive = join(input, `${name}.tgz`);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  assert.equal(hash.digest('hex'), digest);
  archives.set(name, archive);
}
assert.ok(archives.has('current'));
const home = mkdtempSync(join(process.env.USERPROFILE, 'OC npm '));
const project = join(home, 'project');
const profile = join(home, '.config/openchamber');
const prefix = join(home, 'prefix');
const web = join(prefix, 'node_modules/@openchamber/web');
const node = dirname(process.execPath);
const npm = join(node, 'node_modules/npm/bin/npm-cli.js');
const system = join(process.env.SystemRoot, 'System32');
const env = {
  SystemRoot: process.env.SystemRoot, ComSpec: join(system, 'cmd.exe'),
  PATH: [prefix, node, system].join(';'), PATHEXT: '.COM;.EXE;.BAT;.CMD',
  HOME: home, USERPROFILE: home, TEMP: join(home, 'Temp'), TMP: join(home, 'Temp'),
  APPDATA: join(home, 'Roaming'), LOCALAPPDATA: join(home, 'Local'),
};
const local = {
  ...env, OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_DATA_DIR: profile,
  OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'),
};

function cli(action) {
  const result = execFileSync(env.ComSpec, ['/d', '/c', 'openchamber.cmd', action, '--json'],
    { cwd: project, env: local, encoding: 'utf8', timeout: 90000 });
  assert.ok(!result.includes(local.OPENCHAMBER_LOCAL_TOKEN));
  return JSON.parse(result);
}

function install(name) {
  execFileSync(process.execPath, [npm, 'install', '--global', '--offline', '--no-audit', '--no-fund',
    '--prefix', prefix, '--cache', join(home, 'cache'), archives.get(name)],
  { cwd: project, env, stdio: 'inherit', timeout: 120000 });
  const pkg = JSON.parse(readFileSync(join(web, 'package.json')));
  const component = `@openchamber/web-win32-${process.arch}`;
  assert.equal(pkg.name, '@openchamber/web');
  assert.equal(pkg.private, true);
  assert.equal(pkg.optionalDependencies[component], pkg.version);
  const bin = realpathSync(join(web, 'bin'));
  assert.equal(bin, realpathSync(join(web, 'node_modules', component, 'bin')));
  assert.equal(cli('--version').version, pkg.version);
  if (name === 'current') {
    assert.equal(pkg.version, version);
    assert.ok(readFileSync(join(bin, 'openchamber.exe')).equals(readFileSync(join(root, 'bin/openchamber.exe'))));
  }
  return pkg.version;
}

async function checkProfile(save) {
  const { port } = cli('start');
  try {
    const url = `http://127.0.0.1:${port}/api/session-warming`;
    const response = await fetch(save ? `${url}/duration` : url, {
      method: save ? 'PUT' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${local.OPENCHAMBER_LOCAL_TOKEN}`, 'content-type': 'application/json' },
      body: save ? JSON.stringify({ scope: 'session', minutes: 180 }) : undefined,
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).minutes, 180);
  } finally {
    assert.equal(cli('stop').stoppedCount, 1);
  }
}

try {
  for (const dir of [project, env.TEMP, env.APPDATA, env.LOCALAPPDATA]) mkdirSync(dir);
  const previous = archives.has('previous') && install('previous');
  if (previous) {
    assert.notEqual(previous, version);
    await checkProfile(true);
  }
  install('current');
  const apiHome = join(home, 'API');
  mkdirSync(apiHome);
  const noPipe = spawnSync(realpathSync(join(web, 'bin/openchamber-server.exe')), ['--port', '3000', '--embedded', apiHome], {
    cwd: project, env: local, encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  assert.ifError(noPipe.error);
  assert.equal(noPipe.status, 1);
  assert.match(noPipe.stderr, /invalid embedded endpoint/);
  execFileSync(process.execPath, ['--input-type=module'], {
    cwd: prefix, timeout: 300000, stdio: ['pipe', 'inherit', 'inherit'],
    input: readFileSync(new URL('../npm/check-api.mjs', import.meta.url)),
    env: { ...env, HOME: apiHome, USERPROFILE: apiHome, OC_EMBEDDED_TEST_HOME: apiHome },
  });
  await checkCli(web, version, local);
  await checkProfile(!previous);
  if (previous) {
    assert.equal(install('previous'), previous);
    await checkProfile(false);
    console.log(`Windows ${process.arch}: npm ${previous} to ${version} and back preserved the profile.`);
  } else {
    console.log('::warning::No previous.tgz in the Windows SDK. Cross-version upgrade and rollback remain unverified.');
  }
} finally {
  try {
    if (existsSync(join(prefix, 'openchamber.cmd'))) cli('stop');
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
}
