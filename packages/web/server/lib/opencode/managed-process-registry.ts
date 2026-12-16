
import fsp from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { isString } from '../shared/object-guards.js';
import type {} from './dependency-options.js';
import { linuxManagedProcessRecovery } from './linux-managed-process.js';
import { createDarwinManagedProcessRecovery } from './darwin-managed-process.js';
import { isManagedInstanceId } from './instance-dir.js';
import { captureWindowsLaunch, reapWindowsLaunch } from './windows-process-identity.js';
import type { ProcessEnvironment } from '../environment/variables.js';

const defaultExecFileAsync = promisify(execFile);
type SpawnedChild = Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode'>;

export interface ManagedProcessRegistration {
  pid?: number | undefined;
  child?: SpawnedChild;
  ownerPid?: number;
  port?: number | null;
  binary?: unknown;
  runtime?: unknown;
  launchFingerprint?: string | null;
  appVersion?: string | undefined;
  instanceId?: string | undefined;
  callbackUrl?: string | undefined;
  darwinLease?: boolean;
  darwinDirect?: boolean;
}

export interface ReapOptions {
  log?: ((message: string) => void) | undefined;
  signal?: AbortSignal;
}

interface StoredProcessEntry {
  pid: number;
  scope?: unknown;
  ownerPid?: unknown;
  port?: unknown;
  identity?: unknown;
  ownerIdentity?: unknown;
  startedAt?: unknown;
  launchId?: unknown;
  binary?: unknown;
  launchFingerprint?: unknown;
  appVersion?: unknown;
  instanceId?: unknown;
  callbackUrl?: unknown;
  darwinLease?: unknown;
  darwinDirect?: unknown;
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
const isProcessPid = (value: unknown): value is number => isInteger(value) && value > 1 && value <= 0x7fffffff;
const isStoredEntry = (value: unknown): value is StoredProcessEntry => Boolean(value) && hasFields(value) && isProcessPid(value.pid);
const launchRecordName = (entry: StoredProcessEntry) => {
  const launchId = entry.launchId;
  const suffix = typeof launchId === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(launchId)
    ? launchId
    : Date.parse(String(entry.startedAt));
  return `${entry.pid}-${suffix}.json`;
};

const isPidAlive = (pid: number) => {
  if (!isProcessPid(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(hasFields(error) && error.code === 'ESRCH');
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const orphanSweepSignal = (signal?: AbortSignal) => {
  const budget = AbortSignal.timeout(10_000);
  return signal ? AbortSignal.any([signal, budget]) : budget;
};

export async function waitForOrphanSweep<T>(signal: AbortSignal, run: () => Promise<T>, snapshot: () => T | Promise<T>): Promise<T> {
  if (signal.aborted) return snapshot();
  let onAbort: () => void = () => {};
  const interrupted = new Promise<T>((resolve) => {
    onAbort = () => resolve(snapshot());
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([run(), interrupted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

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
  let claimInFlight = false;
  let claimToRestore: { previous: StoredProcessEntry; claimed: StoredProcessEntry } | undefined;
  const entryFilePath = (pid: number) => path.join(dir, `${pid}.json`);
  const recordFilePath = (entry: StoredProcessEntry) => recovery
    ? entryFilePath(entry.pid)
    : path.join(dir, launchRecordName(entry));
  const registered = new Map<number | SpawnedChild, string>();
  const writeEntryFile = async (entry: StoredProcessEntry, signal?: AbortSignal) => {
    const filePath = recordFilePath(entry);
    const tmp = `${filePath}.tmp-${process.pid}`;
    try {
      signal?.throwIfAborted();
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(tmp, JSON.stringify(entry, null, 2), signal ? { signal } : undefined);
      signal?.throwIfAborted();
      await fs.rename(tmp, filePath);
      return true;
    } catch {
      await fs.rm(tmp, { force: true }).catch(() => {});
      return false;
    }
  };

  const readAllEntries = async (signal?: AbortSignal) => {
    let names = [];
    try {
      names = await fs.readdir(dir);
    } catch {
      return [];
    }
    const out: Array<{ entry: StoredProcessEntry; filePath: string; raw: string }> = [];
    for (const name of names.filter((value) => value.endsWith('.json'))) {
      if (signal?.aborted) break;
      const filePath = path.join(dir, name);
      try {
        const raw = await fs.readFile(filePath, signal ? { encoding: 'utf8', signal } : 'utf8');
        if (signal?.aborted) break;
        const entry: unknown = JSON.parse(raw);
        if (isStoredEntry(entry)) {
          if (entry.scope === dir && (filePath === entryFilePath(entry.pid) || filePath === recordFilePath(entry))) {
            out.push({ entry, filePath, raw });
          }
        } else {
          await fs.rm(filePath, { force: true });
        }
      } catch (error) {
        if (error instanceof SyntaxError) await fs.rm(filePath, { force: true }).catch(() => {});
      }
    }
    return out;
  };

  const readBirth = async (pid: number): Promise<ProcessBirth | null> => {
    return process.platform === 'linux' ? linuxManagedProcessRecovery.readIdentity(pid) : null;
  };

  const registerManagedProcess = async ({ child, pid = child?.pid, ownerPid, port, binary, runtime, launchFingerprint, appVersion, instanceId, callbackUrl, darwinLease, darwinDirect }: ManagedProcessRegistration = {}) => {
    if (!isProcessPid(pid) || (child && child.pid !== pid)) return;
    const owner = isProcessPid(ownerPid) ? ownerPid : process.pid;
    const windowsLaunch = process.platform === 'win32' ? await captureWindowsLaunch(child, pid, owner) : null;
    const birth = recovery ? await recovery.readIdentity(pid) : await readBirth(pid);
    const identity = birth && !birth.exited && (!child || (child.exitCode === null && child.signalCode === null)) ? birth.id : null;
    const entry = {
      pid,
      scope: dir,
      ownerPid: owner,
      port: Number.isInteger(port) ? port : null,
      binary: isString(binary) ? binary : null,
      runtime: isString(runtime) ? runtime : 'web',
      startedAt: new Date().toISOString(),
      ...(!recovery && { launchId: randomUUID() }),
      ...(darwinLease === true && { darwinLease: true }),
      ...(darwinDirect === true && { darwinDirect: true }),
      ...(recovery ? {
        identity: identity ?? undefined,
        ownerIdentity: (await recovery.readIdentity(owner))?.id,
        launchFingerprint,
        appVersion,
        instanceId,
        callbackUrl,
      } : { identity, ...windowsLaunch }),
    };
    if (recovery) {
      await recovery.withLock(dir, () => writeEntryFile(entry));
    } else {
      if (await writeEntryFile(entry)) registered.set(child ?? pid, recordFilePath(entry));
    }
  };

  const removeEntryFile = async (pid: number, filePath = entryFilePath(pid)) => {
    try {
      await fs.rm(filePath, { force: true });
    } catch {
      void 0;
    }
  };

  const unregisterManagedProcess = async (pid?: number, child?: SpawnedChild) => {
    if (!isProcessPid(pid)) return;
    if (!recovery) {
      const key = child ?? pid;
      const filePath = registered.get(key);
      if (!filePath) return;
      registered.delete(key);
      return removeEntryFile(pid, filePath);
    }
    await recovery.withLock(dir, async () => {
      const birth = await recovery.readIdentity(pid);
      if (birth?.exited || !isPidAlive(pid)) {
        await removeEntryFile(pid);
      }
    });
  };

  const readUnixProcInfo = async (pid: number) => {
    try {
      const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'ppid=,pgid=,command='], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
      });
      const line = (stdout || '').trim();
      if (!line) return null;
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
      if (!match) return null;
      return { ppid: Number(match[1]), pgid: Number(match[2]), command: match[3] };
    } catch {
      return null;
    }
  };

  const killOrphan = async (pid: number, isAlive: () => boolean | Promise<boolean>, groupLeader = true) => {
    const signalTree = async (signal: NodeJS.Signals) => {
      if (!await isAlive()) return false;
      if (groupLeader) {
        try { process.kill(-pid, signal); } catch { void 0; }
        if (!await isAlive()) return true;
      }
      try { process.kill(pid, signal); } catch { void 0; }
      return true;
    };

    if (!await signalTree('SIGTERM')) return false;
    for (let waited = 0; waited < 1500 && await isAlive(); waited += 150) {
      await sleep(150);
    }
    if (await isAlive()) {
      await signalTree('SIGKILL');
      await sleep(300);
    }
    return true;
  };

  const processEntry = async (entry: StoredProcessEntry, { log, signal }: ReapOptions) => {
    if (!isPidAlive(entry.pid)) return false;

    const ownerGone = isProcessPid(entry.ownerPid) && !isPidAlive(entry.ownerPid);

    if (process.platform === 'darwin' && entry.darwinLease === true && ownerGone) {
      // This hint only delays startup while the launch's own pipe closes.
      // No registry field can authorize sending a signal on macOS fallback.
      while (!signal?.aborted && isPidAlive(entry.pid)) await sleep(100);
      // The lease proves ownership of the original group, not detached groups
      // started by OpenCode. Supervisor exit is not a receipt for the tree.
      return false;
    }

    if (process.platform === 'win32') {
      const result = await reapWindowsLaunch(entry.pid, entry.ownerPid, entry.identity, entry.ownerIdentity, signal);
      if (result === 'stopped') {
        log?.(`[lifecycle] reaped orphaned OpenCode pid ${entry.pid}`);
        return true;
      }
      if (result === 'unknown' && ownerGone && !signal?.aborted) {
        log?.(`[lifecycle] left pid ${entry.pid} alone: cannot verify the recorded OpenCode process instance`);
      }
      return false;
    }
    if (process.platform !== 'linux') {
      if (ownerGone) log?.(`[lifecycle] left pid ${entry.pid} alone: cannot verify the recorded OpenCode process instance${isInteger(entry.port) ? ` on port ${entry.port}` : ''}`);
      return false;
    }

    const { identity } = entry;
    if (!isString(identity)) return false;
    const startedByUs = async () => !signal?.aborted && matchesBirth(await readBirth(entry.pid), identity) && !signal?.aborted;
    if (!await startedByUs()) return false;

    const info = await readUnixProcInfo(entry.pid);
    if (!info || !commandIdentifiesOurServer(info.command, entry)) return false;

    const orphaned = info.ppid === 1 || ownerGone;
    if (!orphaned) return false;

    if (!await killOrphan(entry.pid, startedByUs, info.pgid === entry.pid)) return false;
    if (isPidAlive(entry.pid)) {
      const birth = await readBirth(entry.pid);
      if (!birth || matchesBirth(birth, identity)) return false;
    }
    log?.(`[lifecycle] reaped orphaned OpenCode pid ${entry.pid} (owner ${entry.ownerPid}, registry ${dir}, reaper ${process.pid})`);
    return true;
  };

  const reapOrphanedProcesses = async (options: ReapOptions = {}) => {
    const { log } = options;
    const signal = orphanSweepSignal(options.signal);
    let inspected = 0;
    let reaped = 0;
    const snapshot = () => ({ inspected, reaped });
    if (recovery) {
      const result = await recoverOrphanedProcess<never>(async () => null, { log, signal });
      return { inspected: result.inspected, reaped: result.reaped };
    }
    return waitForOrphanSweep(signal, async () => {
      const records = await readAllEntries(signal);
      for (const { entry, filePath, raw } of records) {
        if (signal.aborted) break;
        inspected += 1;
        let drop = false;
        try {
          const wasReaped = await processEntry(entry, { log, signal });
          if (signal.aborted) break;
          if (wasReaped) reaped += 1;
          const unverifiedDarwinCleanup = process.platform === 'darwin'
            && (entry.darwinLease === true || entry.darwinDirect === true);
          drop = !unverifiedDarwinCleanup && (wasReaped || !isPidAlive(entry.pid));
        } catch (error) {
          log?.(`[lifecycle] reap check failed for pid ${entry.pid}: ${(hasFields(error) ? error.message : undefined) ?? error}`);
        }
        if (drop) {
          try {
            if (await fs.readFile(filePath, { encoding: 'utf8', signal }) === raw && !signal.aborted) await fs.rm(filePath, { force: true });
          } catch {
            void 0;
          }
        }
      }
      return snapshot();
    }, snapshot);
  };

  const recoverOrphanedProcess = async <T>(
    accept: (candidate: ManagedProcessCandidate) => Promise<T | null>,
    { log, signal = orphanSweepSignal(), callbackUrl, requestedPort }: ReapOptions & { callbackUrl?: string | undefined; requestedPort?: number | null } = {},
  ) => {
    if (!recovery) throw new Error('Managed OpenCode recovery is unavailable');
    if (claimInFlight) throw new Error('The previous OpenCode ownership change is still settling');
    let inspected = 0;
    let reaped = 0;
    let portOwnedByAnotherListener = false;
    let legacyPortPid: number | undefined;
    let adopted: { value: T; pid: number; isAlive: () => boolean; verifyAlive?: () => Promise<boolean>; close: () => Promise<void> } | null = null;
    const snapshot = () => ({ inspected, reaped, adopted, portOwnedByAnotherListener, legacyPortPid, timedOut: signal.aborted && !adopted });
    return waitForOrphanSweep(signal, () => recovery.withLock(dir, async () => {
      if (signal.aborted) return snapshot();
      if (claimToRestore) {
        const { previous, claimed } = claimToRestore;
        const current = await fs.readFile(entryFilePath(previous.pid), { encoding: 'utf8', signal }).catch((error: unknown) => {
          if (hasFields(error) && error.code === 'ENOENT') return null;
          throw error;
        });
        if (signal.aborted) return snapshot();
        if (current === JSON.stringify(claimed, null, 2) && !await writeEntryFile(previous, signal)) {
          if (signal.aborted) return snapshot();
          throw new Error('Could not restore the previous OpenCode registry owner');
        }
        claimToRestore = undefined;
        if (signal.aborted) return snapshot();
      }
      const records = await readAllEntries(signal);
      for (const { entry } of records) {
        if (signal.aborted) break;
        inspected += 1;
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
        if (signal.aborted) break;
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
        if (signal.aborted) break;
        if (currentOwner ? !currentOwner.exited && currentOwner.id === ownerIdentity : isPidAlive(ownerPid)) continue;

        const stillMatches = async () => {
          const birth = await recovery.readIdentity(pid);
          if (!birth && isPidAlive(pid)) throw new Error('Could not verify the surviving OpenCode process identity');
          return matchesBirth(birth, identity);
        };
        if (!birth) throw new Error('Could not verify the surviving OpenCode process identity');
        const stopWorker = async (stopSignal?: AbortSignal) => {
          await killOrphan(pid, async () => !stopSignal?.aborted && await stillMatches() && !stopSignal?.aborted);
          if (stopSignal?.aborted) throw stopSignal.reason;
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
            if (signal.aborted) break;
            if (await stillMatches()) throw error;
          }
          if (signal.aborted) break;
          if (value !== null) {
            const newOwner = await recovery.readIdentity(process.pid);
            const sameWorker = await stillMatches();
            if (signal.aborted) break;
            if (!sameWorker) {
              await removeEntryFile(pid);
              continue;
            }
            if (!newOwner) throw new Error('Could not claim managed OpenCode process in registry');
            const claimed = { ...entry, ownerPid: process.pid, ownerIdentity: newOwner.id };
            claimInFlight = true;
            try {
              if (!await writeEntryFile(claimed, signal)) {
                if (signal.aborted) break;
                throw new Error('Could not claim managed OpenCode process in registry');
              }
              if (signal.aborted) {
                // rename cannot be cancelled once submitted. Keep the lock
                // until the original owner is restored; the caller has timed out.
                claimToRestore = { previous: entry, claimed };
                if (await writeEntryFile(entry)) claimToRestore = undefined;
                break;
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
            } finally {
              claimInFlight = false;
            }
            break;
          }
        }
        const sameWorker = await stillMatches();
        if (signal.aborted) break;
        if (sameWorker) {
          await stopWorker(signal);
          if (signal.aborted) break;
          reaped += 1;
          log?.(`[lifecycle] reaped orphaned OpenCode pid ${pid}`);
        }
        if (!isPidAlive(pid)) await removeEntryFile(pid);
      }
      return snapshot();
    }), snapshot);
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
      if (!/^\d+(?:-[0-9a-f-]+)?\.json$/.test(file)) continue;
      const entry: unknown = await fsp.readFile(path.join(dir, file), 'utf8').then((raw) => JSON.parse(raw), () => null).catch(() => null);
      if (!isStoredEntry(entry) || entry.scope !== dir || !isPidAlive(entry.pid)) continue;
      if (file !== `${entry.pid}.json` && file !== launchRecordName(entry)) continue;
      if (isManagedInstanceId(entry.instanceId)) protectedIds.add(entry.instanceId);
      else if (isProcessPid(entry.ownerPid)) protectedIds.add(String(entry.ownerPid));
    }
  }
  return protectedIds;
};
