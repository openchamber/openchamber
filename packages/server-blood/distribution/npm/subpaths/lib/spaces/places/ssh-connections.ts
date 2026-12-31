import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { binding } from '../../../native.js';
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process';
import type { createSshConnections as Create, SshConnectionsOptions, SshLease } from '../../../../contracts/lib/spaces/places/ssh-connections.js';
export type { SshConnections, SshConnectionsOptions, SshLease } from '../../../../contracts/lib/spaces/places/ssh-connections.js';

type Space = string | null;
type Connection = {
  space: Space; child: ChildProcessWithoutNullStreams; folder: string; leases: number; provenAt: number;
  proof?: Promise<boolean> | undefined; idle?: NodeJS.Timeout | undefined;
};
type Hooks = Required<Pick<SshConnectionsOptions, 'spawnMaster' | 'spawnGuard' | 'onExit'>>;
const destinationOf = binding<(host: string, pattern: RegExp) => string[] | null>('isolated.sshDestination');
const dockerPattern = /^ssh:\/\/(?:([^@:/]+)@)?([^@:/]+)(?::(\d+))?$/;
const unsafe = /[\p{Cc}'$%]/u;
const startMaster: Hooks['spawnMaster'] = (file, args) => spawn(file, args, { shell: false, windowsHide: true, stdio: 'pipe' });
const startGuard: Hooks['spawnGuard'] = pid => spawn('/bin/sh', ['-c', 'read -r line; kill -TERM "$1"', 'sh', String(pid)], { shell: false, stdio: ['pipe', 'ignore', 'ignore'] });
const atExit: Hooks['onExit'] = callback => {
  process.prependListener('exit', callback);
  return () => process.off('exit', callback);
};
const plain: SshLease = { path: null, release() {} };

function kill(child: Pick<ChildProcess, 'kill'>, signal: NodeJS.Signals) {
  try { child.kill(signal); } catch { return; }
}
function discard(folder: string) {
  try { fs.rmSync(folder, { recursive: true, force: true }); } catch { return; }
}
function findSsh(searchPath: string) {
  return searchPath.split(delimiter).filter(isAbsolute).map(folder => join(folder, 'ssh')).find(file => {
    try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; }
  });
}
const withoutAcl = (folders: string[]) => process.platform !== 'darwin' || new Promise<boolean>(resolve => {
  execFile('/bin/ls', ['-lden', ...folders], { timeout: 5000, env: { LC_ALL: 'C' } }, (error, out) => resolve(!error && !/^ ?\d+: .*\ballow\b/m.test(out)));
});
async function ownersOnly(directory: string) {
  const uid = process.getuid?.();
  const folders = [directory];
  for (let folder = directory; folder !== dirname(folder);) folders.unshift(folder = dirname(folder));
  for (const folder of folders) {
    const stats = await fs.promises.stat(folder);
    if (stats.uid !== uid && stats.uid !== 0) return false;
    if (stats.uid === uid && !(stats.mode & 0o077)) break;
    if (stats.mode & 0o022 && !(stats.mode & 0o1000)) return false;
  }
  return withoutAcl(folders);
}
function removeAbandoned(directory: string) {
  for (const name of fs.readdirSync(directory)) {
    const pid = Number(/^(\d+)-/.exec(name)?.[1]);
    if (!(pid > 1)) continue;
    try { process.kill(pid, 0); }
    catch (error) { if (error instanceof Error && 'code' in error && error.code === 'ESRCH') discard(join(directory, name)); }
  }
}

export const createSshConnections: typeof Create = ({
  dockerHost, directory, environment = process.env, platform = process.platform, spawnMaster = startMaster,
  spawnGuard = startGuard, onExit = atExit, now = Date.now, lastIdleMs = 600000,
}) => {
  const searchPath = environment.PATH ?? '';
  const destination = destinationOf(dockerHost, dockerPattern);
  const ssh = platform === 'win32' ? undefined : findSsh(searchPath);
  let root = join(directory, `${process.pid}-${randomBytes(3).toString('hex')}`);
  const usableRoot = () => !unsafe.test(root) && Buffer.byteLength(join(root, '000', 's')) <= 86;
  const shareable = ssh !== undefined && destination !== null && !unsafe.test(ssh + searchPath) && usableRoot();
  const alive = new Set<Connection>();
  let current: Connection[] = [];
  let state: 'new' | 'preparing' | 'ready' = 'new';
  let closed = false;
  let opened = 0;
  let failures = 0;
  let retryAt = -Infinity;
  let forgetExit: (() => void) | undefined;

  function endAll() {
    for (const { child } of alive) kill(child, 'SIGTERM');
    discard(root);
  }
  function retire(connection: Connection) {
    current = current.filter(other => other !== connection);
    clearTimeout(connection.idle);
    connection.child.stdin.end();
    if (!connection.leases) kill(connection.child, 'SIGTERM');
  }
  function pauseOpening() { retryAt = now() + Math.min(60000, 5000 * 2 ** failures++); }
  const echo = (connection: Connection, timeout: number) => new Promise<boolean>(resolve => {
    const { stdout, stdin } = connection.child;
    const mark = randomBytes(12).toString('hex');
    let heard = '';
    const timer = setTimeout(() => finish(false), timeout);
    const fail = () => finish(false);
    function finish(answer: boolean) {
      clearTimeout(timer);
      stdout.off('data', read);
      connection.child.off('close', fail).off('error', fail);
      if (answer) connection.provenAt = now();
      resolve(answer);
    }
    function read(chunk: Buffer) {
      heard = (heard + chunk.toString('latin1')).slice(-4096);
      if (heard.includes(mark)) finish(true);
    }
    stdout.on('data', read);
    connection.child.once('close', fail).once('error', fail);
    stdin.write(`${mark}\n`);
  });
  const prove = (connection: Connection, timeout: number) =>
    connection.proof ??= echo(connection, timeout).finally(() => { connection.proof = undefined; });
  function expire(connection: Connection) {
    if (!current.includes(connection)) return;
    const spare = current.some(other => other !== connection && other.space === connection.space);
    connection.idle = setTimeout(() => retire(connection), spare ? 60000 : lastIdleMs).unref();
  }
  function makeFolder(file: string) {
    if (!opened) {
      fs.mkdirSync(root, { mode: 0o700 });
      forgetExit = onExit(endAll);
    }
    const folder = join(root, String(++opened));
    fs.mkdirSync(folder, { mode: 0o700 });
    fs.writeFileSync(join(folder, 'ssh'), `#!/bin/sh\nPATH='${searchPath}'\nexport PATH\nexec '${file}' -S '${join(folder, 's')}' -o ControlMaster=no "$@"\n`, { mode: 0o700 });
    return folder;
  }
  function connect(space: Space) {
    if (!ssh || !destination) return;
    let folder: string;
    let child: ChildProcessWithoutNullStreams;
    try {
      folder = makeFolder(ssh);
      const options = ['ControlMaster=yes', 'ControlPersist=no', 'BatchMode=yes', 'ClearAllForwardings=yes', 'ConnectTimeout=10', 'ServerAliveInterval=15', 'ServerAliveCountMax=3'];
      child = spawnMaster(ssh, ['-T', '-a', '-x', '-S', join(folder, 's'), ...options.flatMap(option => ['-o', option]), ...destination, 'cat']);
    } catch { pauseOpening(); return; }
    const connection: Connection = { space, child, folder, leases: 0, provenAt: -Infinity };
    alive.add(connection);
    current.push(connection);
    const guard = child.pid === undefined ? null : spawnGuard(child.pid);
    const unguarded = () => kill(child, 'SIGTERM');
    guard?.on('error', unguarded).on('exit', unguarded).unref();
    guard?.stdin?.on('error', () => {});
    const gone = () => {
      if (guard) kill(guard, 'SIGKILL');
      alive.delete(connection);
      retire(connection);
      discard(folder);
    };
    child.on('error', gone).on('exit', gone);
    child.stdin.on('error', () => {});
    child.stdout.resume();
    child.stderr.resume();
    void prove(connection, 15000).then(ready => {
      if (!ready) {
        kill(child, 'SIGTERM');
        retire(connection);
        pauseOpening();
        return;
      }
      failures = 0;
      retryAt = -Infinity;
      if (!connection.leases) expire(connection);
    });
  }
  async function prepareRoot() {
    try {
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const real = fs.realpathSync(directory);
      if (!await ownersOnly(real)) return false;
      root = join(real, basename(root));
      if (!usableRoot()) return false;
      removeAbandoned(real);
      return true;
    } catch { return false; }
  }
  function open(space: Space) {
    if (state === 'ready') return connect(space);
    if (state === 'preparing') return;
    state = 'preparing';
    void prepareRoot().then(ready => {
      if (closed) return;
      state = ready ? 'ready' : 'new';
      if (ready) connect(space); else pauseOpening();
    });
  }
  function release(connection: Connection) {
    if (--connection.leases) return;
    if (current.includes(connection)) expire(connection); else kill(connection.child, 'SIGTERM');
  }
  async function usable(connection: Connection) {
    if (now() - connection.provenAt < 5000) return true;
    const answer = await prove(connection, 3000);
    if (!answer) retire(connection);
    return answer;
  }

  return {
    async lease(space) {
      if (!shareable || closed) return plain;
      const free = current.filter(connection => connection.space === space && connection.leases < 4);
      if (!free.length && now() >= retryAt) open(space);
      const connection = free.find(({ provenAt }) => provenAt !== -Infinity);
      if (!connection) return plain;
      connection.leases++;
      clearTimeout(connection.idle);
      if (!await usable(connection) || closed || !current.includes(connection)) {
        release(connection);
        if (!closed && now() >= retryAt && !current.some(other => other.space === space)) open(space);
        return plain;
      }
      let released = false;
      return {
        path: connection.folder + delimiter + searchPath,
        release({ killed } = { killed: false }) {
          if (released) return;
          released = true;
          if (killed) retire(connection);
          release(connection);
        },
      };
    },
    close() {
      if (closed) return;
      closed = true;
      for (const connection of current) retire(connection);
      const finish = () => { endAll(); forgetExit?.(); forgetExit = undefined; };
      if (alive.size) setTimeout(finish, 5000).unref(); else finish();
    },
  };
};
