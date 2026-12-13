import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism, freemem, loadavg, totalmem } from 'node:os';

const GiB = 1024 ** 3;
const memoryLimit = () => Math.min(totalmem(), process.constrainedMemory?.() || Infinity);

export function heavyRunCapacity() {
  return Math.max(1, Math.min(4, Math.floor(memoryLimit() / (8 * GiB)), Math.floor(availableParallelism() / 3)));
}

const readMacPressure = () =>
  execFileSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8', timeout: 2000 });

export function pressureReason(
  holders?: number,
  {
    platform = process.platform,
    load = loadavg,
    parallelism = availableParallelism,
    macPressure = readMacPressure,
  } = {},
): string | null {
  if ((load()[0] ?? 0) > parallelism() * 1.2) return 'high CPU load';
  let available = freemem();
  let swapping = false;
  if (platform === 'linux') {
    const info = readFileSync('/proc/meminfo', 'utf8');
    const kb = (key: string) => Number(info.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))?.[1]) * 1024;
    available = kb('MemAvailable');
    swapping = kb('SwapTotal') - kb('SwapFree') > GiB;
  } else if (platform === 'darwin') {
    const level = Number(macPressure().trim());
    if (level > 2 || (level === 2 && holders !== 0)) return 'macOS memory pressure';
    return null;
  }
  if (process.constrainedMemory?.()) available = Math.min(available, process.availableMemory());
  const reserve = Math.min(2 * GiB, memoryLimit() / 5);
  if (available < reserve) return 'low available memory';
  if (platform === 'win32' && available < reserve * 2) {
    const pageFile = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '(Get-CimInstance Win32_PageFileUsage | Measure-Object CurrentUsage -Sum).Sum'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    swapping = Number(pageFile.trim()) > 1024;
  }
  return swapping && available < reserve * 2 ? 'low available memory with swap in use' : null;
}
