import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The private npm package contains the native component and the UI from
// the same build. Keep the revision check for retries over SSH.
export function packRemoteWeb(run, checkout, output, revision, archive) {
  const { version } = JSON.parse(readFileSync(path.join(checkout, 'package.json'), 'utf8'));
  const target = path.join(output, `openchamber-web-${version}.tgz`);
  if (existsSync(target)) throw new Error(`Move the previous archive before packing: ${target}`);
  const env = { OPENCHAMBER_RUNTIME: 'blood' };
  if (!archive) mkdirSync('/tmp/opencode', { recursive: true, mode: 0o700 });
  const staging = archive ? null : mkdtempSync('/tmp/opencode/oc-dev-package-');
  try {
    const direct = archive ? path.resolve(archive) : path.join(staging, 'direct.tar.gz');
    if (!archive) {
      run('bun', ['run', 'build:web'], { cwd: checkout, env });
      run('bun', ['run', 'pack:blood', direct], { cwd: checkout, env });
    }
    run('node', [path.join(checkout, 'packages/server-blood/distribution/npm/pack.mjs'),
      version, direct, '--local', ...(revision ? [revision] : [])], { cwd: output });
    return target;
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true });
  }
}

function selectArchive(run, host, archive) {
  const platform = run('ssh', ['-T', '--', host, 'uname -sm'], { capture: true, label: `Detect platform on ${host}` });
  const arch = platform === 'Linux x86_64' ? 'x64' : /^Linux (aarch64|arm64)$/.test(platform) ? 'arm64' : null;
  if (!arch) throw new Error(`Unsupported deployment target ${host}: ${platform}`);
  const directory = statSync(archive).isDirectory();
  const file = directory ? path.join(archive, `linux-${arch}.tgz`) : archive;
  const hash = createHash('sha256');
  const fd = openSync(file, 'r');
  try {
    const block = Buffer.alloc(1024 * 1024);
    let size;
    while ((size = readSync(fd, block)) > 0) hash.update(block.subarray(0, size));
  } finally {
    closeSync(fd);
  }
  const digest = hash.digest('hex');
  if (directory && readFileSync(`${file}.sha256`, 'utf8').trim() !== digest) {
    throw new Error(`Invalid SHA256 for ${file}`);
  }
  return { file, digest };
}

export function deployGlobalWeb(remotes, options, { run, step, quote, log }) {
  for (const remote of remotes) {
    if (typeof remote.host !== 'string' || !remote.host || remote.host.startsWith('-') ||
        !Number.isInteger(remote.port) || remote.port < 1 || remote.port > 65535 ||
        (remote.packageManager && !['bun', 'npm'].includes(remote.packageManager)) ||
        (remote.serviceScope && !['user', 'system'].includes(remote.serviceScope)) ||
        (remote.service && !/^[\w@.-]+\.service$/.test(remote.service))) {
      throw new Error(`Invalid remote deployment ${remote.id}: check host, port, packageManager, service and serviceScope.`);
    }
  }
  const rollback = options.rollback;
  if (rollback && (options.ref || options.archive || !/^(latest|\d+\.\d+\.\d+(?:-[\w.-]+)?)$/.test(rollback))) {
    throw new Error('Use --rollback with a registry version or latest, without --ref or --archive.');
  }

  const revision = rollback ? '' : run('git', [
    'rev-parse', '--verify', '--end-of-options', `${options.ref ?? 'bohdan/dev'}^{commit}`,
  ], { capture: true, label: `Resolve source ref ${options.ref ?? 'bohdan/dev'}` });
  const installer = readFileSync(new URL('./remote-web-install.sh', import.meta.url), 'utf8');
  const scratch = !rollback && !options.archive ? mkdtempSync(path.join(os.tmpdir(), 'oc-dev-remote-')) : null;
  const checkout = scratch && path.join(scratch, 'source');
  let archive = options.archive;
  let preserveArchive = false;
  try {
    if (checkout) {
      run('git', ['worktree', 'add', '--detach', checkout, revision]);
      step(`Building web package from ${revision}`, () => {
        run('bun', ['install', '--frozen-lockfile'], { cwd: checkout });
        archive = packRemoteWeb(run, checkout, scratch, revision);
      });
    }
    const failed = [];
    for (const remote of remotes) {
      let stdin = 'ignore';
      try {
        const selected = archive && selectArchive(run, remote.host, path.resolve(archive));
        const args = [rollback ? 'registry' : 'source', remote.port, remote.serviceScope ?? 'user',
          remote.service ?? '', rollback ? `@openchamber/web@${rollback}` : '', revision,
          remote.packageManager ?? '', selected?.digest ?? ''];
        const command = ['bash', '-c', installer, 'oc-dev-remote', ...args].map(quote).join(' ');
        if (selected) stdin = openSync(selected.file, 'r');
        step(`Installing global OpenChamber on ${remote.host}`, () => run('ssh', [
          '-T', '--', remote.host, command,
        ], { stdin, label: `Global install on ${remote.host}` }));
      } catch (error) {
        failed.push(error.message);
        log.error(error.message);
      } finally {
        if (stdin !== 'ignore') closeSync(stdin);
      }
    }
    if (failed.length) {
      preserveArchive = Boolean(scratch && archive);
      if (preserveArchive) log.info(`Retry with --ref ${revision} --archive ${quote(archive)}`);
      throw new Error(`Remote deployment failed on ${failed.length} target(s).`);
    }
  } finally {
    if (checkout && existsSync(checkout)) run('git', ['worktree', 'remove', '--force', checkout]);
    if (scratch && !preserveArchive) rmSync(scratch, { recursive: true, force: true });
  }
}
