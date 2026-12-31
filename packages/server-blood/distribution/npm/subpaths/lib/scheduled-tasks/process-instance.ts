import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { win32 } from 'node:path';
import { binding } from '../../native.js';
import type { ProcessInstanceDependencies, readProcessInstance as Read } from '../../../contracts/lib/scheduled-tasks/process-instance.js';
export type { ProcessInstanceDependencies } from '../../../contracts/lib/scheduled-tasks/process-instance.js';

const parse = binding<(kind: string, value: string) => string | null>('tasks.instance');
const execute = promisify(execFile);
let boot: Promise<string> | undefined;
let self: Promise<string | null> | undefined;
function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (error) {
    if (error instanceof Error && 'code' in error) {
      if (error.code === 'ESRCH') return false;
      if (error.code === 'EPERM') return true;
    }
    throw error;
  }
}
async function inspect(pid: number, deps?: ProcessInstanceDependencies) {
  const { platform = process.platform, env = process.env, readFileImpl: read = readFile,
    execFileImpl: run = execute, exists = alive } = deps ?? {};
  if (!exists(pid)) return null;
  const options = { timeout: 2000, maxBuffer: 65536, windowsHide: true, env: { ...env, LC_ALL: 'C', TZ: 'UTC' } };
  async function bootId() {
    const raw = platform === 'linux' ? await read('/proc/sys/kernel/random/boot_id', 'utf8')
      : (await run('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid'], options)).stdout;
    const id = parse('boot', raw);
    if (!id) throw new Error('Invalid OS boot identity');
    return id;
  }
  try {
    if (platform === 'win32') {
      const binary = win32.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const script = `$ErrorActionPreference = 'Stop'; $p = [System.Diagnostics.Process]::GetProcessById(${pid}); try { $p.StartTime.ToUniversalTime().Ticks.ToString([Globalization.CultureInfo]::InvariantCulture) } finally { $p.Dispose() }`;
      const { stdout } = await run(binary, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden',
        '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], options);
      const value = parse(platform, stdout);
      if (!value) throw new Error('Invalid Windows process start time');
      return `win32:${value}`;
    }
    if (platform !== 'linux' && platform !== 'darwin') throw new Error(`Process instance checks are unavailable on ${platform}`);
    const raw = platform === 'linux' ? await read(`/proc/${pid}/stat`, 'utf8')
      : (await run('/bin/ps', ['-p', String(pid), '-o', 'lstart='], options)).stdout;
    const value = parse(platform, raw);
    if (!value) throw new Error(`Invalid ${platform === 'linux' ? 'Linux' : 'macOS'} process start time`);
    const identity = deps ? bootId() : (boot ??= bootId().catch(error => { boot = undefined; throw error; }));
    return `${platform}:${await identity}:${value}`;
  } catch (error) {
    if (!exists(pid)) return null;
    throw error;
  }
}
export const readProcessInstance: typeof Read = (pid, deps) => {
  if (pid === 0) return Promise.resolve(null);
  if (!Number.isSafeInteger(pid) || pid < 0) throw new Error('Invalid process id');
  if (pid !== process.pid || deps) return inspect(pid, deps);
  return self ??= inspect(pid).catch(error => { self = undefined; throw error; });
};
