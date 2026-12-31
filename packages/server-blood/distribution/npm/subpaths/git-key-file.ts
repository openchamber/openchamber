import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { binding } from './native.js';
import { hasGitCredentialErrorCode } from './lib/git/input-guards.js';
import type { CredentialFileExecutor, SshSnapshotOptions } from './lib/git/credential-contracts.js';

const header = binding<(prefix: string) => boolean>('git.sshHeader');
const fingerprint = binding<(output: string) => string>('git.sshFingerprint');
const createOnly = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY;
const unavailable = ['ENOENT', 'EACCES', 'EPERM'];
export const keyError = (code: string, message: string) => Object.assign(new Error(message), { code });

export const executeKeyFile: CredentialFileExecutor = (file, args, {
  input = '', deadline = Date.now() + 30000, controls, env,
} = {}) => new Promise((resolve, reject) => {
  const child = spawn(file, args, { windowsHide: true, env: env ? { ...process.env, ...env } : process.env });
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  let writeFailed = false;
  child.stdin.on('error', error => { writeFailed = !hasGitCredentialErrorCode(error, ['EPIPE']); });
  child.stdout.on('data', chunk => out.push(chunk));
  child.stderr.on('data', chunk => err.push(chunk));
  const stop = (signal: NodeJS.Signals) => {
    try { child.kill(signal); } catch { void 0; }
  };
  const timeout = setTimeout(() => {
    stop('SIGTERM');
    setTimeout(() => stop('SIGKILL'), 1000).unref();
  }, Math.max(1, deadline - Date.now())).unref();
  let finished = false;
  const finish = (code: number | null, error?: Error) => {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    controls?.detachChild(child);
    if (error) return reject(error);
    const result = { code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() };
    if (code === 0 && !writeFailed) resolve(result);
    else reject(Object.assign(new Error('SSH key verification failed'), result));
  };
  child.once('error', error => finish(null, error));
  child.once('close', code => finish(code));
  controls?.attachChild(child);
  child.stdin.end(input);
});

export const fileIdentity = (stats: { dev: number | bigint; ino: number | bigint }) => `${stats.dev}:${stats.ino}`;
export async function removeOwnedFile(path: string, identity: string | null | undefined, files: typeof fs) {
  try {
    if (fileIdentity(await files.stat(path)) !== identity) return false;
    await files.rm(path, { force: true });
    return true;
  } catch (error) {
    return hasGitCredentialErrorCode(error, ['ENOENT']);
  }
}

async function openSource(requested: string, { fsImpl: files = fs, realpath = fs.realpath, rejectSymlinkPath,
  requirePrivateMode, approvedRoot, expectedSourceIdentity }: SshSnapshotOptions) {
  let handle: fs.FileHandle | undefined;
  let bytes: Buffer | undefined;
  const changed = () => keyError('SSH_KEY_CHANGED', 'Managed SSH key changed');
  const symlink = () => keyError('SSH_KEY_CHANGED', 'Managed SSH key symlinks are not allowed');
  const invalid = () => keyError('SSH_KEY_NOT_PRIVATE', 'Not an SSH private key');
  try {
    const before = rejectSymlinkPath ? await files.lstat(requested, { bigint: true }) : undefined;
    if (before?.isSymbolicLink()) throw symlink();
    const sourcePath = await realpath(requested);
    if (approvedRoot && dirname(sourcePath) !== approvedRoot) throw changed();
    if (rejectSymlinkPath && requested !== sourcePath) throw symlink();
    handle = await files.open(sourcePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || stat.size < 1n || stat.size > 131072n) throw invalid();
    if (before && (before.dev !== stat.dev || before.ino !== stat.ino)) throw changed();
    const sourceIdentity = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
    if (expectedSourceIdentity && sourceIdentity !== expectedSourceIdentity) throw changed();
    bytes = await handle.readFile();
    if (!header(bytes.subarray(0, 512).toString('ascii'))) throw invalid();
    if (requirePrivateMode && process.platform !== 'win32' && (stat.mode & 0o077n)) {
      throw keyError('SSH_KEY_INSECURE_PERMISSIONS', 'SSH private key permissions are too broad');
    }
    return { sourcePath, sourceIdentity, bytes };
  } catch (error) {
    bytes?.fill(0);
    if (hasGitCredentialErrorCode(error, ['SSH_KEY_CHANGED', 'SSH_KEY_NOT_PRIVATE', 'SSH_KEY_INSECURE_PERMISSIONS'])) throw error;
    throw keyError('SSH_KEY_UNREADABLE', 'Managed SSH key is unavailable');
  } finally {
    await handle?.close().catch(() => {});
  }
}

export async function snapshot(options: SshSnapshotOptions, required: (value: unknown, name: string) => string) {
  const { fsImpl: files = fs, snapshotRoot: root, controls, deadline, passphrase, execute = executeKeyFile } = options;
  const { sourcePath, sourceIdentity, bytes } = await openSource(required(options.privateKeyPath, 'private key path'), options);
  let handle: fs.FileHandle | undefined;
  let privateKeyPath = '';
  let snapshotIdentity: string;
  try {
    const name = required(options.operationId, 'operation ID').replace(/[^a-zA-Z0-9_-]/g, '_');
    if (root == null) throw Object.assign(new TypeError(`The "path" argument must be of type string. Received ${root}`),
      { code: 'ERR_INVALID_ARG_TYPE' });
    privateKeyPath = join(root, `${name}.key`);
    await files.mkdir(root, { mode: 0o700, recursive: true });
    const info = await files.lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Managed SSH key snapshot directory is invalid');
    if (process.platform !== 'win32') await files.chmod(root, 0o700);
    handle = await files.open(privateKeyPath, createOnly, 0o600);
    await handle.writeFile(bytes);
    snapshotIdentity = fileIdentity(await handle.stat());
    await handle.chmod(0o600);
  } catch (cause) {
    if (!privateKeyPath) throw cause;
    if (handle) {
      const id = await handle.stat().then(fileIdentity, () => null);
      await handle.close().catch(() => {});
      handle = undefined;
      if (!id || !await removeOwnedFile(privateKeyPath, id, files)) throw new Error('Managed SSH key cleanup failed');
    }
    throw new Error('Managed SSH key snapshot failed', { cause });
  } finally {
    await handle?.close().catch(() => {});
    bytes.fill(0);
  }
  let helper: { path: string; id: string } | undefined;
  let askpassEnv: NodeJS.ProcessEnv | undefined;
  const cleanup = async () => {
    const removed = await removeOwnedFile(privateKeyPath, snapshotIdentity, files);
    const helperRemoved = !helper || await removeOwnedFile(helper.path, helper.id, files);
    return removed && helperRemoved;
  };
  try {
    let publicKey;
    try {
      publicKey = await execute('ssh-keygen', ['-y', '-P', '', '-f', privateKeyPath], { deadline, controls });
    } catch (error) {
      if (!passphrase || hasGitCredentialErrorCode(error, unavailable)) throw error;
      const windows = process.platform === 'win32';
      const system = join(process.env.SystemRoot || 'C:\\Windows', 'System32');
      const path = `${privateKeyPath}.askpass${windows ? '.ps1' : ''}`;
      const file = await files.open(path, createOnly, 0o700);
      try {
        helper = { path, id: fileIdentity(await file.stat()) };
        await file.writeFile(windows
          ? "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\r\n[Console]::Out.WriteLine([Environment]::GetEnvironmentVariable('OPENCHAMBER_GIT_SSH_PASSPHRASE'))\r\n"
          : `#!/bin/sh\nprintf '%s\\n' "$OPENCHAMBER_GIT_SSH_PASSPHRASE"\n`);
        await file.chmod(0o700);
      } finally { await file.close(); }
      askpassEnv = {
        SSH_ASKPASS: windows
          ? `"${join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe')}" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${path}"`
          : path,
        SSH_ASKPASS_REQUIRE: 'force', DISPLAY: ':0', OPENCHAMBER_GIT_SSH_PASSPHRASE: passphrase,
      };
      if (windows) askpassEnv.OPENCHAMBER_GIT_SSH_EXECUTABLE = join(system, 'OpenSSH', 'ssh.exe');
      publicKey = await execute(windows ? join(system, 'OpenSSH', 'ssh-keygen.exe') : 'ssh-keygen',
        ['-y', '-f', privateKeyPath], { deadline, controls, env: askpassEnv });
    }
    const output = await execute('ssh-keygen', ['-lf', '-', '-E', 'sha256'], { input: publicKey.stdout, deadline, controls });
    const derived = fingerprint(String(output.stdout));
    if (!derived) throw new Error('Missing fingerprint');
    return Object.freeze({ privateKeyPath, snapshotIdentity, sourcePath, sourceIdentity, fingerprint: derived, askpassEnv, cleanup });
  } catch (error) {
    if (!await cleanup()) throw new Error('Managed SSH key cleanup failed');
    if (hasGitCredentialErrorCode(error, unavailable)) throw new Error('Managed SSH key verification is unavailable', { cause: error });
    throw keyError('SSH_KEY_UNVERIFIABLE', 'Managed SSH key is encrypted or unverifiable');
  }
}
