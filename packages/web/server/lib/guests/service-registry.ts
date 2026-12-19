
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';
import type { ChildProcess, ExecFileOptionsWithStringEncoding } from 'node:child_process';
import { hasErrorCode, hasErrorMessage } from './input-guards.js';
import { orphanSweepSignal, waitForOrphanSweep } from '../opencode/managed-process-registry.js';
import { captureWindowsLaunch, reapWindowsLaunch, windowsLaunchProofSchema } from '../opencode/windows-process-identity.js';
import { linuxManagedProcessRecovery } from '../opencode/linux-managed-process.js';

export interface GuestServiceRegistryOptions {
  fs?: typeof fsp;
  execFileAsync?: (file: string, args: string[], options: ExecFileOptionsWithStringEncoding) => Promise<{ stdout: string }>;
  platform?: NodeJS.Platform;
  signalProcess?: (pid: number, signal: NodeJS.Signals | 0) => boolean;
}

export interface RecordedGuestService {
  pid: number;
  execPath: string;
  child?: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode'>;
  guestId: string;
  token: string;
  entry: string;
}

export const SERVICE_TOKEN_ENV = 'OPENCHAMBER_SERVICE_TOKEN';

const STOP_GRACE_MS = 5_000;
const STOP_POLL_MS = 100;
const PROBE_TIMEOUT_MS = 5_000;

const recordSchema = z.object({
  pid: z.number().int().min(2).max(0x7fffffff),
  ownerPid: z.number().int().min(2).max(0x7fffffff),
  guestId: z.string(),
  tokenSha256: z.string().regex(/^[0-9a-f]{64}$/),
  execPath: z.string().min(1),
  entry: z.string().min(1),
  startedAt: z.number().optional(),
  launchId: z.uuid().optional(),
  identity: z.string().optional(),
  ownerIdentity: z.string().optional(),
});

export const guestServiceRegistryDir = (dataDir: string) => path.join(dataDir, 'guest-services');

const digestToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

const sleep = (ms: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms);
});

export const createGuestServiceRegistry = ({
  fs = fsp,
  execFileAsync = promisify(execFile),
  platform = process.platform,
  signalProcess = (pid, signal) => process.kill(pid, signal),
}: GuestServiceRegistryOptions = {}) => {
  const isPidAlive = (pid: number) => {
    if (platform === 'linux' && linuxManagedProcessRecovery.readIdentity(pid)?.exited) return false;
    try {
      signalProcess(pid, 0);
      return true;
    } catch (error) {
      return !(hasErrorCode(error) && error.code === 'ESRCH');
    }
  };

  const recordGuestService = async (dir: string, { pid, guestId, token, entry, execPath, child }: RecordedGuestService) => {
    const windowsLaunch = platform === 'win32' ? await captureWindowsLaunch(child, pid, process.pid) : null;
    const record = {
      pid,
      ownerPid: process.pid,
      guestId,
      tokenSha256: digestToken(token),
      execPath,
      entry,
      startedAt: Date.now(),
      launchId: crypto.randomUUID(),
      ...windowsLaunch,
    };
    const filePath = path.join(dir, `${pid}-${record.launchId}.json`);
    const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(tmp, JSON.stringify(record), { mode: 0o600 });
      await fs.rename(tmp, filePath);
      return filePath;
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      console.warn(`[guests] could not record guest service pid ${pid} for crash recovery: ${(hasErrorCode(error) ? error.code : undefined) ?? (hasErrorMessage(error) ? error.message : undefined) ?? error}`);
    }
  };

  const releaseGuestService = async (filePath: string) => {
    await fs.rm(filePath, { force: true }).catch(() => {});
  };

  const readLinuxProcess = async (pid: number) => {
    try {
      const [environ, stat] = await Promise.all([
        fs.readFile(`/proc/${pid}/environ`, 'utf8'),
        fs.readFile(`/proc/${pid}/stat`, 'utf8'),
      ]);
      const [, parentPid] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const prefix = `${SERVICE_TOKEN_ENV}=`;
      const token = environ.split('\0').find((line) => line.startsWith(prefix))?.slice(prefix.length) ?? null;
      return { parentPid: Number.parseInt(parentPid ?? '', 10), token };
    } catch {
      return null;
    }
  };

  const readPsProcess = async (pid: number) => {
    try {
      const { stdout } = await execFileAsync('ps', ['-E', '-ww', '-o', 'ppid=,command=', '-p', String(pid)], {
        encoding: 'utf8',
        timeout: PROBE_TIMEOUT_MS,
      });
      const parent = stdout.match(/^\s*(\d+)\s/);
      if (!parent) return null;
      const token = stdout.match(new RegExp(`(?:^|\\s)${SERVICE_TOKEN_ENV}=(\\S+)`))?.[1] ?? null;
      return { parentPid: Number.parseInt(parent[1] ?? '', 10), token };
    } catch {
      return null;
    }
  };

  const inspect = async (record: z.infer<typeof recordSchema>): Promise<'gone' | 'owned' | 'orphaned' | 'unknown'> => {
    if (!isPidAlive(record.pid)) return 'gone';
    const info = platform === 'linux' ? await readLinuxProcess(record.pid) : await readPsProcess(record.pid);
    if (!info) return 'unknown';
    if (!info.token || digestToken(info.token) !== record.tokenSha256) return 'unknown';
    return info.parentPid === record.ownerPid ? 'owned' : 'orphaned';
  };

  const stopProcess = async (record: z.infer<typeof recordSchema>, signal?: AbortSignal) => {
    const { pid } = record;
    if (signal?.aborted || await inspect(record) !== 'orphaned' || signal?.aborted) return;
    try {
      signalProcess(pid, 'SIGTERM');
    } catch {
      return;
    }
    for (let waited = 0; waited < STOP_GRACE_MS && !signal?.aborted && isPidAlive(pid); waited += STOP_POLL_MS) {
      await sleep(STOP_POLL_MS);
    }
    if (signal?.aborted || await inspect(record) !== 'orphaned' || signal?.aborted) return;
    try {
      signalProcess(pid, 'SIGKILL');
    } catch {
      void 0;
    }
    await sleep(STOP_POLL_MS);
  };

  const reapOrphanedGuestServices = async (dir: string, { log, signal: cancellation }: { log?: (message: string) => void; signal?: AbortSignal } = {}) => {
    const signal = orphanSweepSignal(cancellation);
    let inspected = 0;
    let reaped = 0;
    const snapshot = () => ({ inspected, reaped });
    const reap = async (name: string) => {
      const filePath = path.join(dir, name);
      try {
        if (signal.aborted) return false;
        const raw = await fs.readFile(filePath, { encoding: 'utf8', signal });
        if (signal.aborted) return false;
        const parsed = recordSchema.safeParse(JSON.parse(raw));
        if (!parsed.success) {
          await fs.rm(filePath, { force: true });
          return false;
        }
        const record = parsed.data;
        const recordName = `${record.pid}-${record.launchId ?? record.startedAt}.json`;
        if (name !== `${record.pid}.json` && name !== recordName) return false;
        const windowsResult = platform === 'win32'
          ? await reapWindowsLaunch(record.pid, windowsLaunchProofSchema.safeParse(record).data, signal)
          : null;
        const state = windowsResult === null ? await inspect(record) : windowsResult;
        if (signal.aborted || state === 'owned') return false;
        if (state === 'unknown' && (platform !== 'win32' || isPidAlive(record.pid))) {
          if (platform === 'win32' && isPidAlive(record.ownerPid) && !record.ownerIdentity) return false;
          log?.(`[guests] left pid ${record.pid} alone: cannot verify the recorded guest service instance`);
          return false;
        }
        let stopped = state === 'stopped';
        if (state === 'orphaned') {
          if (record.startedAt === undefined || !Number.isSafeInteger(record.startedAt)) return false;
          await stopProcess(record, signal);
          stopped = !isPidAlive(record.pid);
        }
        if (signal.aborted || (!stopped && isPidAlive(record.pid))) return false;
        if (stopped) log?.(`[guests] stopped guest service ${record.guestId} (pid ${record.pid}) left running by a host that exited`);
        if (await fs.readFile(filePath, { encoding: 'utf8', signal }) === raw && !signal.aborted) await fs.rm(filePath, { force: true });
        return stopped;
      } catch (error) {
        if (!signal.aborted && error instanceof SyntaxError) await fs.rm(filePath, { force: true }).catch(() => {});
        return false;
      }
    };
    return waitForOrphanSweep(signal, async () => {
      const entries = await fs.readdir(dir).catch(() => []);
      for (const name of entries) {
        if (signal.aborted) break;
        const writer = name.match(/\.json\.tmp-(\d+)-[0-9a-f]+$/);
        if (writer && !isPidAlive(Number.parseInt(writer[1] ?? '', 10))) {
          await fs.rm(path.join(dir, name), { force: true }).catch(() => {});
        } else if (name.endsWith('.json')) {
          inspected += 1;
          if (await reap(name)) reaped += 1;
        }
      }
      return snapshot();
    }, snapshot);
  };

  return { recordGuestService, releaseGuestService, reapOrphanedGuestServices };
};

const defaultRegistry = createGuestServiceRegistry();

export const recordGuestService = defaultRegistry.recordGuestService;
export const releaseGuestService = defaultRegistry.releaseGuestService;
export const reapOrphanedGuestServices = defaultRegistry.reapOrphanedGuestServices;
