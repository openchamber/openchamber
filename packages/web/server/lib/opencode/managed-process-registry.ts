
import fsp from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isString } from '../shared/object-guards.js';
import type {} from './dependency-options.js';
import { linuxManagedProcessRecovery } from './linux-managed-process.js';
import { createDarwinManagedProcessRecovery } from './darwin-managed-process.js';
import { isManagedInstanceId } from './instance-dir.js';
import type { ProcessEnvironment } from '../environment/variables.js';

const defaultExecFileAsync = promisify(execFile);

export interface ManagedProcessRegistration {
  pid?: number | undefined;
  ownerPid?: number;
  port?: number | null;
  binary?: unknown;
  runtime?: unknown;
  launchFingerprint?: string | null;
  appVersion?: string | undefined;
  instanceId?: string | undefined;
  callbackUrl?: string | undefined;
}

export interface ReapOptions {
  log?: ((message: string) => void) | undefined;
}

interface StoredProcessEntry {
  pid: number;
  scope?: unknown;
  ownerPid?: unknown;
  port?: unknown;
  identity?: unknown;
  ownerIdentity?: unknown;
  binary?: unknown;
  launchFingerprint?: unknown;
  appVersion?: unknown;
  instanceId?: unknown;
  callbackUrl?: unknown;
}

export interface ManagedProcessCandidate {
  pid: number;
  port: number;
  launchFingerprint: string;
  appVersion: string | undefined;
  instanceId: string | undefined;
}

export type ManagedProcessRecovery = {
  readWorker: (pid: number, port: number, cwd: string, bindHost: string, binary: string) => Promise<{ env: ProcessEnvironment; origin: string } | null>;
  withLock: <T>(directory: string, run: () => Promise<T>) => Promise<T>;
} & (
  | { platform: 'linux'; readIdentity: (pid: number) => ProcessBirth | null }
  | { platform: 'darwin'; readIdentity: (pid: number) => Promise<ProcessBirth | null> }
);

interface ProcessBirth {
  id: string;
  exited: boolean;
}

const matchesBirth = (birth: ProcessBirth | null, identity: string) => birth?.id === identity && !birth.exited;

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

export const createManagedProcessRegistry = ({ directory, fs = fsp, execFileAsync = defaultExecFileAsync, recovery, installationScoped = false }: {
  directory: string;
  fs?: typeof fsp;
  execFileAsync?: typeof defaultExecFileAsync;
  recovery?: ManagedProcessRecovery | undefined;
  installationScoped?: boolean;
}) => {
  const dir = path.resolve(directory);
  const entryFilePath = (pid: number) => path.join(dir, `${pid}.json`);
  const writeEntryFile = async (entry: StoredProcessEntry) => {
    try {
      await fs.mkdir(dir, { recursive: true });
      const filePath = entryFilePath(entry.pid);
      const tmp = `${filePath}.tmp-${process.pid}`;
      await fs.writeFile(tmp, JSON.stringify(entry, null, 2));
      await fs.rename(tmp, filePath);
      return true;
    } catch {
      return false;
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
          if (entry.scope === dir && filePath === entryFilePath(entry.pid)) out.push({ entry, filePath });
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

  const registerManagedProcess = async ({ pid, ownerPid, port, binary, runtime, launchFingerprint, appVersion, instanceId, callbackUrl }: ManagedProcessRegistration = {}) => {
    if (!isProcessPid(pid)) return;
    const owner = isProcessPid(ownerPid) ? ownerPid : process.pid;
    const entry = {
      pid,
      scope: dir,
      ownerPid: owner,
      port: Number.isInteger(port) ? port : null,
      binary: isString(binary) ? binary : null,
      runtime: isString(runtime) ? runtime : 'web',
      startedAt: new Date().toISOString(),
      ...(recovery && {
        identity: (await recovery.readIdentity(pid))?.id,
        ownerIdentity: (await recovery.readIdentity(owner))?.id,
        launchFingerprint,
        appVersion,
        instanceId,
        callbackUrl,
      }),
    };
    if (recovery) {
      await recovery.withLock(dir, () => writeEntryFile(entry));
    } else {
      await writeEntryFile(entry);
    }
  };

  const removeEntryFile = async (pid: number) => {
    try {
      await fs.rm(entryFilePath(pid), { force: true });
    } catch {
      void 0;
    }
  };

  const unregisterManagedProcess = async (pid?: number) => {
    if (!isProcessPid(pid)) return;
    if (!recovery) return removeEntryFile(pid);
    await recovery.withLock(dir, async () => {
      const birth = await recovery.readIdentity(pid);
      if (birth?.exited || !isPidAlive(pid)) {
        await removeEntryFile(pid);
      }
    });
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

  const killOrphan = async (pid: number, isAlive: () => boolean | Promise<boolean> = () => isPidAlive(pid)) => {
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

    const signalTree = async (signal: NodeJS.Signals) => {
      if (!await isAlive()) return;
      try {
        process.kill(-pid, signal);
      } catch {
        void 0;
      }
      if (await isAlive()) {
        try { process.kill(pid, signal); } catch { void 0; }
      }
    };

    await signalTree('SIGTERM');
    for (let waited = 0; waited < 1500 && await isAlive(); waited += 150) {
      await sleep(150);
    }
    if (await isAlive()) {
      await signalTree('SIGKILL');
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
    if (recovery) {
      const { inspected, reaped } = await recoverOrphanedProcess<never>(async () => null, { log });
      return { inspected, reaped };
    }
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

  const recoverOrphanedProcess = async <T>(
    accept: (candidate: ManagedProcessCandidate) => Promise<T | null>,
    { log, callbackUrl, requestedPort }: ReapOptions & { callbackUrl?: string | undefined; requestedPort?: number | null } = {},
  ) => {
    if (!recovery) throw new Error('Managed OpenCode recovery is unavailable');
    return recovery.withLock(dir, async () => {
      const records = await readAllEntries();
      let reaped = 0;
      let portOwnedByAnotherListener = false;
      let legacyPortPid: number | undefined;
      let adopted: { value: T; pid: number; isAlive: () => boolean; verifyAlive?: () => Promise<boolean>; close: () => Promise<void> } | null = null;
      for (const { entry } of records) {
        const { pid, ownerPid, ownerIdentity, identity, binary, port, launchFingerprint, appVersion, instanceId } = entry;
        if (!isPidAlive(pid)) {
          await removeEntryFile(pid);
          continue;
        }
        if (!isString(identity) || !identity) {
          if (requestedPort && port === requestedPort) legacyPortPid = pid;
          continue;
        }
        const birth = await recovery.readIdentity(pid);
        if (birth ? !matchesBirth(birth, identity) : !isPidAlive(pid)) {
          await removeEntryFile(pid);
          continue;
        }
        const callbackChanged = callbackUrl && isString(entry.callbackUrl) && callbackUrl !== entry.callbackUrl;
        if (callbackChanged && !installationScoped) {
          if (birth && requestedPort && port === requestedPort) portOwnedByAnotherListener = true;
          continue;
        }
        if (!isProcessPid(ownerPid) || !isString(ownerIdentity)) continue;
        const currentOwner = await recovery.readIdentity(ownerPid);
        if (currentOwner ? !currentOwner.exited && currentOwner.id === ownerIdentity : isPidAlive(ownerPid)) continue;

        const stillMatches = async () => {
          const birth = await recovery.readIdentity(pid);
          if (!birth && isPidAlive(pid)) throw new Error('Could not verify the surviving OpenCode process identity');
          return matchesBirth(birth, identity);
        };
        if (!birth) throw new Error('Could not verify the surviving OpenCode process identity');
        const stopWorker = async () => {
          await killOrphan(pid, stillMatches);
          if (await stillMatches()) throw new Error('Could not stop the surviving OpenCode process');
        };
        if (!callbackChanged && isString(binary) && isInteger(port) && port > 0 && port <= 65535 && isString(launchFingerprint)) {
          let value: T | null = null;
          try {
            value = await accept({
              pid, port, launchFingerprint,
              appVersion: isString(appVersion) ? appVersion : undefined,
              instanceId: isManagedInstanceId(instanceId) ? instanceId : undefined,
            });
          } catch (error) {
            if (await stillMatches()) throw error;
          }
          if (value !== null) {
            const newOwner = await recovery.readIdentity(process.pid);
            if (!await stillMatches()) {
              await removeEntryFile(pid);
              continue;
            }
            if (!newOwner || !await writeEntryFile({ ...entry, ownerPid: process.pid, ownerIdentity: newOwner.id })) {
              throw new Error('Could not claim managed OpenCode process in registry');
            }
            adopted = {
              value, pid,
              isAlive: recovery.platform === 'linux'
                ? () => matchesBirth(recovery.readIdentity(pid), identity)
                : () => isPidAlive(pid),
              ...(recovery.platform === 'darwin' && { verifyAlive: stillMatches }),
              close: async () => {
                await stopWorker();
                await unregisterManagedProcess(pid).catch(() => log?.(`[lifecycle] could not clear the stopped OpenCode registry record for pid ${pid}`));
              },
            };
            break;
          }
        }
        if (await stillMatches()) {
          await stopWorker();
          reaped += 1;
          log?.(`[lifecycle] reaped orphaned OpenCode pid ${pid}`);
        }
        if (!isPidAlive(pid)) await removeEntryFile(pid);
      }
      return { inspected: records.length, reaped, adopted, portOwnedByAnotherListener, legacyPortPid };
    });
  };

  return { registerManagedProcess, unregisterManagedProcess, reapOrphanedProcesses, recovery, supportsRecovery: !!recovery, recoverOrphanedProcess };
};

export type ManagedProcessRegistry = ReturnType<typeof createManagedProcessRegistry>;

const desktopProcess: NodeJS.Process & { resourcesPath?: string } = process;

export const createWebManagedProcessRegistry = (dataDir: string, env: NodeJS.ProcessEnv = process.env, {
  resourcesPath = desktopProcess.resourcesPath,
  readDarwinProcess,
}: {
  resourcesPath?: string;
  readDarwinProcess?: Parameters<typeof createDarwinManagedProcessRecovery>[1];
} = {}) => {
  const desktopRegistryId = env.OPENCHAMBER_DESKTOP_REGISTRY_ID;
  const desktopScope = desktopRegistryId && /^[a-f0-9]{64}$/.test(desktopRegistryId)
    ? `desktop-${desktopRegistryId}` : 'desktop';
  const desktop = env.OPENCHAMBER_RUNTIME === 'desktop';
  const scope = desktop ? desktopScope : 'web';
  let recovery: ManagedProcessRecovery | undefined;
  if (process.platform === 'linux') recovery = linuxManagedProcessRecovery;
  if (process.platform === 'darwin' && desktop && resourcesPath) {
    const isDev = env.OPENCHAMBER_ELECTRON_DEV === '1';
    const helperDirectory = isDev && env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR
      ? env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR : path.join(resourcesPath, 'opencode-server');
    const helper = path.join(helperDirectory, 'opencode-process-probe');
    if (!isDev || existsSync(helper)) recovery = createDarwinManagedProcessRecovery(helper, readDarwinProcess);
  }
  return createManagedProcessRegistry({
    directory: path.join(dataDir, 'managed-opencode', scope),
    recovery,
    installationScoped: desktop && desktopScope !== 'desktop',
  });
};

export const protectedManagedInstanceIds = async (dataDir: string) => {
  const root = path.join(dataDir, 'managed-opencode');
  const directories = await fsp.readdir(root, { withFileTypes: true }).catch(() => []);
  const protectedIds = new Set<string>();
  for (const directory of directories) {
    if (!directory.isDirectory()) continue;
    const dir = path.join(root, directory.name);
    for (const file of await fsp.readdir(dir).catch(() => [])) {
      if (!/^\d+\.json$/.test(file)) continue;
      const entry: unknown = await fsp.readFile(path.join(dir, file), 'utf8').then((raw) => JSON.parse(raw), () => null).catch(() => null);
      if (!isStoredEntry(entry) || entry.scope !== dir || file !== `${entry.pid}.json` || !isPidAlive(entry.pid)) continue;
      if (isManagedInstanceId(entry.instanceId)) protectedIds.add(entry.instanceId);
      else if (isProcessPid(entry.ownerPid)) protectedIds.add(String(entry.ownerPid));
    }
  }
  return protectedIds;
};
