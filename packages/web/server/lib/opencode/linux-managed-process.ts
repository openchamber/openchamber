import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { endianness } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export const readLinuxProcessIdentity = (pid: number, includeZombie = false): string | null => {
  try {
    const boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const start = fields[19];
    return (includeZombie || fields[0] !== 'Z') && start ? `${boot}:${start}` : null;
  } catch {
    return null;
  }
};

const fileIdentity = async (file: string) => {
  const stat = await fs.stat(file, { bigint: true });
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
};

export const linuxLaunchFingerprint = async (binary: string, args: string[]) => {
  const { APPDIR, APPIMAGE } = process.env;
  const mountedPath = (file: string) => APPIMAGE && APPDIR && file.startsWith(`${APPDIR}/`);
  const normalize = (file: string) => mountedPath(file) ? path.relative(APPDIR ?? '', file) : file;
  const files = await Promise.all([binary, ...args.filter(arg => arg.startsWith('/'))].map(file =>
    fileIdentity(mountedPath(file) && APPIMAGE ? APPIMAGE : file)));
  return createHash('sha256').update(JSON.stringify([normalize(binary), args.map(normalize), files])).digest('hex');
};

const littleEndian = endianness() === 'LE';
const loopbackListeners = [
  { table: 'tcp', address: littleEndian ? '0100007F' : '7F000001', hostname: '127.0.0.1', compatible: ['localhost', '127.0.0.1', '0.0.0.0'] },
  { table: 'tcp6', address: littleEndian ? '00000000000000000000000001000000' : '00000000000000000000000000000001', hostname: '[::1]', compatible: ['localhost', '::1', '[::1]', '::', '[::]'] },
];

export const readLinuxManagedEnvironment = async (pid: number, port: number, cwd: string, bindHost: string) => {
  const [runningDirectory, expectedDirectory, executable] = await Promise.all([
    fs.readlink(`/proc/${pid}/cwd`), fs.realpath(cwd), fs.readlink(`/proc/${pid}/exe`),
  ]);
  if (runningDirectory !== expectedDirectory || executable.endsWith(' (deleted)')) return null;
  const fdDir = `/proc/${pid}/fd`;
  const links = new Set(await Promise.all((await fs.readdir(fdDir)).map(fd => fs.readlink(`${fdDir}/${fd}`).catch(() => ''))));
  const localPort = port.toString(16).toUpperCase().padStart(4, '0');
  let connectHost;
  for (const { table, address, hostname, compatible } of loopbackListeners) {
    if (!compatible.includes(bindHost)) continue;
    const listeners = await fs.readFile(`/proc/${pid}/net/${table}`, 'utf8').catch(() => '');
    const wildcard = '0'.repeat(address.length);
    if (listeners.split('\n').some(line => {
      const [, local, , state, , , , , , inode] = line.trim().split(/\s+/);
      return state === '0A' && (local === `${address}:${localPort}` || local === `${wildcard}:${localPort}`) && links.has(`socket:[${inode}]`);
    })) {
      connectHost = hostname;
      break;
    }
  }
  if (!connectHost) throw new Error('Could not verify the surviving OpenCode listener');

  const raw = await fs.readFile(`/proc/${pid}/environ`, 'utf8');
  const env = Object.fromEntries(raw.split('\0').filter(entry => entry.includes('=')).map(entry => {
    const index = entry.indexOf('=');
    return [entry.slice(0, index), entry.slice(index + 1)];
  }));
  return { env, origin: `http://${connectHost}:${port}` };
};

export const withLinuxRegistryLock = async <T>(directory: string, run: () => Promise<T>) => {
  const address = `\0openchamber-managed-${createHash('sha256').update(directory).digest('hex')}`;
  const deadline = Date.now() + 60_000;
  const server = createServer(socket => socket.destroy());
  for (;;) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(address, () => {
          server.off('error', reject);
          resolve();
        });
      });
      break;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EADDRINUSE') || Date.now() >= deadline) throw error;
      await delay(50);
    }
  }
  try {
    return await run();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
};
