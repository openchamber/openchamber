import { execFile, type ExecFileOptionsWithStringEncoding } from 'node:child_process';
import { readFile as read } from 'node:fs/promises';
import { win32 } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
type ProcessOptions = {
  platform?: NodeJS.Platform;
  readFile?: (path: string, encoding: 'utf8') => Promise<string>;
  executeFile?: (file: string, args: string[], options: ExecFileOptionsWithStringEncoding) => Promise<{ stdout: string }>;
};

export async function readWorkflowProcessStart(pid: number, {
  platform = process.platform, readFile = read, executeFile = execute,
}: ProcessOptions = {}) {
  if (!Number.isSafeInteger(pid) || pid < 1) return null;
  const options: ExecFileOptionsWithStringEncoding = {
    encoding: 'utf8', timeout: 5000, maxBuffer: 16384, windowsHide: true,
  };
  try {
    switch (platform) {
      case 'linux': {
        const [boot, stat] = await Promise.all([
          readFile('/proc/sys/kernel/random/boot_id', 'utf8'), readFile(`/proc/${pid}/stat`, 'utf8'),
        ]);
        const ticks = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)[19];
        return boot.trim() && /^\d+$/.test(ticks ?? '') ? `linux:${boot.trim()}:${ticks}` : null;
      }
      case 'darwin': {
        options.env = { ...process.env, LC_ALL: 'C', TZ: 'UTC' };
        const { stdout } = await executeFile('/bin/ps', ['-p', String(pid), '-o', 'lstart='], options);
        const start = stdout.trim().replace(/\s+/g, ' ');
        return start ? `darwin:${start}` : null;
      }
      case 'win32': {
        const executable = win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const command = `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().Ticks.ToString()`;
        const { stdout } = await executeFile(executable, [
          '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64'),
        ], options);
        return /^\d+$/.test(stdout.trim()) ? `win32:${stdout.trim()}` : null;
      }
      default: return null;
    }
  } catch {
    return null;
  }
}
