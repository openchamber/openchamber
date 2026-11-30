
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isString } from '../shared/object-guards.js';
import type {} from './dependency-options.js';

const defaultExecFileAsync = promisify(execFile);

export interface ManagedProcessRegistration {
  pid?: number | undefined;
  ownerPid?: number;
  port?: number | null;
  binary?: unknown;
  runtime?: unknown;
}

export interface ReapOptions {
  log?: ((message: string) => void) | undefined;
}

interface StoredProcessEntry {
  pid: number;
  scope?: unknown;
  ownerPid?: unknown;
  port?: unknown;
}

const hasFields = (value: unknown): value is { pid?: unknown; code?: unknown; message?: unknown } => value != null;
const isInteger = (value: unknown): value is number => Number.isInteger(value);
const isProcessPid = (value: unknown): value is number => isInteger(value) && value > 1;
const isStoredEntry = (value: unknown): value is StoredProcessEntry => Boolean(value) && hasFields(value) && isProcessPid(value.pid);

const isPidAlive = (pid: number) => {
  if (!isProcessPid(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return hasFields(error) && error.code === 'EPERM';
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const commandIdentifiesOurServer = (command: string | undefined, entry: StoredProcessEntry) => {
  if (command === undefined) return false;
  const lower = command.toLowerCase();
  if (!lower.includes('opencode') || !lower.includes('serve')) return false;
  if (Number.isInteger(entry.port) && !command.includes(String(entry.port))) return false;
  return true;
};

export const createManagedProcessRegistry = ({ directory, fs = fsp, execFileAsync = defaultExecFileAsync }: {
  directory: string;
  fs?: typeof fsp;
  execFileAsync?: typeof defaultExecFileAsync;
}) => {
  const dir = path.resolve(directory);
  const entryFilePath = (pid: number) => path.join(dir, `${pid}.json`);
  const writeEntryFile = async (entry: StoredProcessEntry & { binary: string | null; runtime: string; startedAt: string }) => {
    try {
      await fs.mkdir(dir, { recursive: true });
      const filePath = entryFilePath(entry.pid);
      const tmp = `${filePath}.tmp-${process.pid}`;
      await fs.writeFile(tmp, JSON.stringify(entry, null, 2));
      await fs.rename(tmp, filePath);
    } catch {
      void 0;
    }
  };

  const readAllEntries = async () => {
    let names = [];
    try {
      names = await fs.readdir(dir);
    } catch {
      return [];
    }
    const out: Array<{ entry: StoredProcessEntry; filePath: string }> = [];
    for (const name of names.filter((value) => value.endsWith('.json'))) {
      const filePath = path.join(dir, name);
      try {
        const entry: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
        if (isStoredEntry(entry)) {
          if (entry.scope === dir) out.push({ entry, filePath });
        } else {
          await fs.rm(filePath, { force: true });
        }
      } catch {
        try {
          await fs.rm(filePath, { force: true });
        } catch {
          void 0;
        }
      }
    }
    return out;
  };

  const registerManagedProcess = async ({ pid, ownerPid, port, binary, runtime }: ManagedProcessRegistration = {}) => {
    if (!isProcessPid(pid)) return;
    await writeEntryFile({
      pid,
      scope: dir,
      ownerPid: isProcessPid(ownerPid) ? ownerPid : process.pid,
      port: Number.isInteger(port) ? port : null,
      binary: isString(binary) ? binary : null,
      runtime: isString(runtime) ? runtime : 'web',
      startedAt: new Date().toISOString(),
    });
  };

  const unregisterManagedProcess = async (pid?: number) => {
    if (!isProcessPid(pid)) return;
    try {
      await fs.rm(entryFilePath(pid), { force: true });
    } catch {
      void 0;
    }
  };

  const readUnixProcInfo = async (pid: number) => {
    try {
      const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'ppid=,command='], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
      });
      const line = (stdout || '').trim();
      if (!line) return null;
      const match = line.match(/^\s*(\d+)\s+(.*)$/);
      if (!match) return null;
      return { ppid: Number.parseInt(match[1] ?? '', 10), command: match[2] };
    } catch {
      return null;
    }
  };

  const readWindowsImageName = async (pid: number) => {
    try {
      const { stdout } = await execFileAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
      });
      return (stdout || '').trim() || null;
    } catch {
      return null;
    }
  };

  const killOrphan = async (pid: number) => {
    if (process.platform === 'win32') {
      try {
        await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          stdio: 'ignore',
          timeout: 5000,
          windowsHide: true,
        });
      } catch {
        void 0;
      }
      return;
    }

    const signalTree = (signal: NodeJS.Signals) => {
      try {
        process.kill(-pid, signal);
      } catch {
        void 0;
      }
      try {
        process.kill(pid, signal);
      } catch {
        void 0;
      }
    };

    signalTree('SIGTERM');
    for (let waited = 0; waited < 1500 && isPidAlive(pid); waited += 150) {
      await sleep(150);
    }
    if (isPidAlive(pid)) {
      signalTree('SIGKILL');
      await sleep(300);
    }
  };

  const processEntry = async (entry: StoredProcessEntry, { log }: ReapOptions) => {
    if (!isPidAlive(entry.pid)) return false;

    const ownerGone = isProcessPid(entry.ownerPid) && !isPidAlive(entry.ownerPid);

    if (process.platform === 'win32') {
      const image = await readWindowsImageName(entry.pid);
      const looksLikeOpencode = image !== null && image.toLowerCase().includes('opencode');
      if (looksLikeOpencode && ownerGone) {
        await killOrphan(entry.pid);
        log?.(`[lifecycle] reaped orphaned OpenCode pid ${entry.pid} (owner ${entry.ownerPid}, registry ${dir}, reaper ${process.pid})`);
        return true;
      }
      return false;
    }

    const info = await readUnixProcInfo(entry.pid);
    if (!info || !commandIdentifiesOurServer(info.command, entry)) return false;

    const orphaned = info.ppid === 1 || ownerGone;
    if (!orphaned) return false;

    await killOrphan(entry.pid);
    log?.(`[lifecycle] reaped orphaned OpenCode pid ${entry.pid} (owner ${entry.ownerPid}, registry ${dir}, reaper ${process.pid})`);
    return true;
  };

  const reapOrphanedProcesses = async ({ log }: ReapOptions = {}) => {
    const records = await readAllEntries();
    if (records.length === 0) return { inspected: 0, reaped: 0 };

    let reaped = 0;
    for (const { entry, filePath } of records) {
      let drop = false;
      try {
        const wasReaped = await processEntry(entry, { log });
        if (wasReaped) reaped += 1;
        drop = wasReaped || !isPidAlive(entry.pid);
      } catch (error) {
        log?.(`[lifecycle] reap check failed for pid ${entry.pid}: ${(hasFields(error) ? error.message : undefined) ?? error}`);
      }
      if (drop) {
        try {
          await fs.rm(filePath, { force: true });
        } catch {
          void 0;
        }
      }
    }

    return { inspected: records.length, reaped };
  };

  return { registerManagedProcess, unregisterManagedProcess, reapOrphanedProcesses };
};

export type ManagedProcessRegistry = ReturnType<typeof createManagedProcessRegistry>;

export const createWebManagedProcessRegistry = (dataDir: string, env: NodeJS.ProcessEnv = process.env) => {
  const desktopRegistryId = env.OPENCHAMBER_DESKTOP_REGISTRY_ID;
  const desktopScope = desktopRegistryId && /^[a-f0-9]{64}$/.test(desktopRegistryId)
    ? `desktop-${desktopRegistryId}` : 'desktop';
  const scope = env.OPENCHAMBER_RUNTIME === 'desktop' ? desktopScope : 'web';
  return createManagedProcessRegistry({ directory: path.join(dataDir, 'managed-opencode', scope) });
};
