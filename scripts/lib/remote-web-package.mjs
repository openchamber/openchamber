import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Bun still resolves bundled dependencies from the registry. Put the
// unpublished SDK beside the emitted importers so Node resolves it locally.
export function packRemoteWeb(run, checkout, output, revision) {
  const staging = mkdtempSync(path.join(output, 'staging-'));
  const pack = (workspace) => path.resolve(staging, run('bun', [
    'pm', 'pack', '--ignore-scripts', '--quiet', '--destination', staging,
  ], { cwd: path.join(checkout, 'packages', workspace), capture: true }));
  try {
    const sdk = pack('sdk');
    const web = pack('web');
    run('tar', ['-xzf', web, '-C', staging]);

    const sdkDirectory = path.join(staging, 'package', 'build', 'node_modules', '@openchamber', 'sdk');
    mkdirSync(sdkDirectory, { recursive: true });
    run('tar', ['-xzf', sdk, '-C', sdkDirectory, '--strip-components=1']);
    const manifestPath = path.join(staging, 'package', 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    delete manifest.dependencies['@openchamber/sdk'];
    manifest.ocDevRevision = revision;
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    const archive = path.join(output, `openchamber-web-${revision}.tgz`);
    run('tar', ['--no-xattrs', '-czf', archive, '-C', staging, 'package'], { env: { COPYFILE_DISABLE: '1' } });
    return archive;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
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
        // The workspace's postinstall builds the SDK before the web build.
        run('bun', ['install', '--frozen-lockfile'], { cwd: checkout });
        run('bun', ['run', '--cwd', 'packages/web', 'build'], {
          cwd: checkout, env: { OPENCHAMBER_SKIP_BUNDLED_OPENCODE_SERVER: '0' },
        });
        archive = packRemoteWeb(run, checkout, scratch, revision);
      });
    }
    const failed = [];
    for (const remote of remotes) {
      const args = [rollback ? 'registry' : 'source', remote.port, remote.serviceScope ?? 'user',
        remote.service ?? '', rollback ? `@openchamber/web@${rollback}` : '', revision,
        remote.packageManager ?? ''];
      const command = ['bash', '-c', installer, 'oc-dev-remote', ...args].map(quote).join(' ');
      const stdin = archive ? openSync(path.resolve(archive), 'r') : 'ignore';
      try {
        step(`Installing global OpenChamber on ${remote.host}`, () => run('ssh', [
          '-T', '--', remote.host, command,
        ], { stdin, label: `Global install on ${remote.host}` }));
      } catch (error) {
        failed.push(error.message);
        log.error(error.message);
      } finally {
        if (archive) closeSync(stdin);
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
