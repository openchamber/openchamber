import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import filesystem from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { linuxManagedProcessRecovery } from '../opencode/linux-managed-process.js';
import { orphanSweepSignal, waitForOrphanSweep } from '../opencode/managed-process-registry.js';
import { captureWindowsLaunch, reapWindowsLaunch, windowsLaunchProofSchema } from '../opencode/windows-process-identity.js';
import { hasErrorCode, hasErrorMessage } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/service-registry.js';
export type { GuestServiceRegistryOptions, RecordedGuestService } from '../../../contracts/lib/guests/service-registry.js';

export const SERVICE_TOKEN_ENV = 'OPENCHAMBER_SERVICE_TOKEN';
export const guestServiceRegistryDir = (root: string) => join(root, 'guest-services');
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const pidSchema = z.number().int().min(2).max(0x7fffffff);
const recordSchema = z.object({
  pid: pidSchema, ownerPid: pidSchema, guestId: z.string(), tokenSha256: z.string().regex(/^[0-9a-f]{64}$/),
  execPath: z.string().min(1), entry: z.string().min(1), startedAt: z.number().optional(), launchId: z.uuid().optional(),
  identity: z.string().optional(), ownerIdentity: z.string().optional(),
});
type RecordData = z.output<typeof recordSchema>;
type SweepOptions = NonNullable<Parameters<typeof API.reapOrphanedGuestServices>[1]>;
const tokenField = `${SERVICE_TOKEN_ENV}=`;
const macToken = new RegExp(`(?:^|\\s)${tokenField}(\\S+)`);

export const createGuestServiceRegistry: typeof API.createGuestServiceRegistry = ({
  fs = filesystem, execFileAsync = promisify(execFile), platform = process.platform,
  signalProcess = (pid: number, signal: NodeJS.Signals | 0) => process.kill(pid, signal),
} = {}) => {
  const releaseGuestService = (file: string) => fs.rm(file, { force: true }).catch(() => undefined);
  const recordGuestService: typeof API.recordGuestService = async (dir, { pid, guestId, token, entry, execPath, child }) => {
    const proof = platform === 'win32' ? await captureWindowsLaunch(child, pid, process.pid) : null;
    const record = { pid, ownerPid: process.pid, guestId, tokenSha256: digest(token), execPath, entry,
      startedAt: Date.now(), launchId: randomUUID(), ...proof };
    const file = join(dir, `${pid}-${record.launchId}.json`);
    const temporary = `${file}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
    try {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
      await fs.rename(temporary, file);
      return file;
    } catch (error) {
      await releaseGuestService(temporary);
      const reason = (hasErrorCode(error) ? error.code : undefined) ?? (hasErrorMessage(error) ? error.message : undefined) ?? error;
      console.warn(`[guests] could not record guest service pid ${pid} for crash recovery: ${reason}`);
      return undefined;
    }
  };
  function alive(pid: number) {
    if (platform === 'linux' && linuxManagedProcessRecovery.readIdentity(pid)?.exited) return false;
    try { signalProcess(pid, 0); return true; }
    catch (error) { return !hasErrorCode(error) || error.code !== 'ESRCH'; }
  }
  async function processInfo(pid: number) {
    if (platform === 'linux') {
      const [env, stat] = await Promise.all(['environ', 'stat'].map(name => fs.readFile(`/proc/${pid}/${name}`, 'utf8')));
      const parent = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1];
      return { parent, token: env.split('\0').find(line => line.startsWith(tokenField))?.slice(tokenField.length) };
    }
    const { stdout } = await execFileAsync('ps', ['-E', '-ww', '-o', 'ppid=,command=', '-p', String(pid)],
      { encoding: 'utf8', timeout: 5000 });
    const parent = /^\s*(\d+)\s/.exec(stdout)?.[1];
    return parent ? { parent, token: macToken.exec(stdout)?.[1] } : null;
  }
  async function inspect(record: RecordData) {
    if (!alive(record.pid)) return 'gone';
    const info = await processInfo(record.pid).catch(() => null);
    if (!info?.token || digest(info.token) !== record.tokenSha256) return 'unknown';
    return Number.parseInt(info.parent ?? '', 10) === record.ownerPid ? 'owned' : 'orphaned';
  }
  async function stop(record: RecordData, signal: AbortSignal) {
    for (const action of ['SIGTERM', 'SIGKILL'] as const) {
      if (signal.aborted || await inspect(record) !== 'orphaned' || signal.aborted) return;
      try { signalProcess(record.pid, action); }
      catch { if (action === 'SIGTERM') return; }
      if (action === 'SIGKILL') await delay(100);
      else for (let i = 0; i < 50 && !signal.aborted && alive(record.pid); i++) await delay(100);
    }
  }
  async function reap(file: string, name: string, signal: AbortSignal, log: SweepOptions['log']) {
    try {
      const read = () => fs.readFile(file, { encoding: 'utf8', signal });
      const raw = await read();
      if (signal.aborted) return false;
      const parsed = recordSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        await releaseGuestService(file);
        return false;
      }
      const record = parsed.data;
      const { pid, ownerPid, startedAt, launchId } = record;
      if (name !== `${pid}.json` && name !== `${pid}-${launchId ?? startedAt}.json`) return false;
      const state = platform === 'win32'
        ? await reapWindowsLaunch(pid, windowsLaunchProofSchema.safeParse(record).data, signal)
        : await inspect(record);
      if (signal.aborted || state === 'owned') return false;
      if (state === 'unknown' && (platform !== 'win32' || alive(pid))) {
        if (platform !== 'win32' || !alive(ownerPid) || record.ownerIdentity) {
          log?.(`[guests] left pid ${pid} alone: cannot verify the recorded guest service instance`);
        }
        return false;
      }
      let stopped = state === 'stopped';
      if (state === 'orphaned') {
        if (!Number.isSafeInteger(startedAt)) return false;
        await stop(record, signal);
        stopped = !alive(pid);
      }
      if (signal.aborted || (!stopped && alive(pid))) return false;
      if (stopped) log?.(`[guests] stopped guest service ${record.guestId} (pid ${pid}) left running by a host that exited`);
      if (await read() === raw && !signal.aborted) await fs.rm(file, { force: true });
      return stopped;
    } catch (error) {
      if (!signal.aborted && error instanceof SyntaxError) await releaseGuestService(file);
      return false;
    }
  }
  const reapOrphanedGuestServices: typeof API.reapOrphanedGuestServices = (dir, options = {}) => {
    const signal = orphanSweepSignal(options.signal);
    let inspected = 0;
    let reaped = 0;
    const snapshot = () => ({ inspected, reaped });
    return waitForOrphanSweep(signal, async () => {
      for (const name of await fs.readdir(dir).catch(() => [])) {
        if (signal.aborted) break;
        const writer = /\.json\.tmp-(\d+)-[0-9a-f]+$/.exec(name);
        const file = join(dir, name);
        if (writer && !alive(Number(writer[1]))) await releaseGuestService(file);
        if (!name.endsWith('.json')) continue;
        inspected++;
        if (await reap(file, name, signal, options.log)) reaped++;
      }
      return snapshot();
    }, snapshot);
  };
  return { recordGuestService, releaseGuestService, reapOrphanedGuestServices };
};
export const { recordGuestService, releaseGuestService, reapOrphanedGuestServices } = createGuestServiceRegistry();
