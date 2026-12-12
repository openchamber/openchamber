import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism, freemem, loadavg, totalmem } from 'node:os';

const GiB = 1024 ** 3;
const memoryLimit = (total = totalmem(), constrained = process.constrainedMemory?.() || Infinity) =>
  Math.min(total, constrained);

export type PressureProbes = {
  platform?: NodeJS.Platform;
  loadavg?: () => number[];
  availableParallelism?: () => number;
  freemem?: () => number;
  totalmem?: () => number;
  constrainedMemory?: () => number;
  availableMemory?: () => number;
  readMeminfo?: () => string;
  readDarwinPressure?: () => string;
};

export function heavyRunCapacity() {
  return Math.max(1, Math.min(4, Math.floor(memoryLimit() / (8 * GiB)), Math.floor(availableParallelism() / 3)));
}

export function pressureReason(probes: PressureProbes = {}): string | null {
  const platform = probes.platform ?? process.platform;
  const readLoadavg = probes.loadavg ?? loadavg;
  const readParallelism = probes.availableParallelism ?? availableParallelism;
  const readFreemem = probes.freemem ?? freemem;
  const readTotalmem = probes.totalmem ?? totalmem;
  const readConstrainedMemory = probes.constrainedMemory ?? (() => process.constrainedMemory?.() ?? 0);
  const readAvailableMemory = probes.availableMemory ?? (() => process.availableMemory());
  const readMeminfo = probes.readMeminfo ?? (() => readFileSync('/proc/meminfo', 'utf8'));
  const readDarwinPressure = probes.readDarwinPressure ?? (() =>
    execFileSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8', timeout: 2000 }));

  if ((readLoadavg()[0] ?? 0) > readParallelism() * 1.2) return 'high CPU load';
  let available = readFreemem();
  let swapping = false;
  if (platform === 'linux') {
    const info = readMeminfo();
    const kb = (key: string) => Number(info.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))?.[1]) * 1024;
    available = kb('MemAvailable');
    swapping = kb('SwapTotal') - kb('SwapFree') > GiB;
  } else if (platform === 'darwin') {
    const pressure = readDarwinPressure();
    if (Number(pressure.trim()) > 1) return 'macOS memory pressure';
    return null;
  }
  const constrained = readConstrainedMemory();
  if (constrained) available = Math.min(available, readAvailableMemory());
  const reserve = Math.min(2 * GiB, memoryLimit(readTotalmem(), constrained || Infinity) / 5);
  if (available < reserve) return 'low available memory';
  return swapping && available < reserve * 2 ? 'low available memory with swap in use' : null;
}
