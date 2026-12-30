import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { createLinuxResourceReader } from './linux-resources.js';

const gb = 1024 ** 3;
const sample = z.number().finite().nonnegative().nullable().catch(null);
export const resourcesSchema = z.object({ cpuLoad: sample, memoryAvailable: sample, diskFree: sample });
export type Resources = z.infer<typeof resourcesSchema>;

const availableMemory = async () => {
  if (process.platform === 'darwin') {
    const { stdout } = await promisify(execFile)('/usr/bin/vm_stat', [], { timeout: 750 });
    const page = /page size of (\d+)/.exec(stdout)?.[1];
    const counts = [...stdout.matchAll(/^Pages (?:free|inactive|speculative):\s+(\d+)/gm)];
    if (page && counts.length === 3) return Number(page) * counts.reduce((n, match) => n + Number(match[1]), 0);
  }
  return os.freemem();
};

const diskAvailable = async (root: string) => {
  let directory = path.resolve(root === '~' ? os.homedir() : root.startsWith('~/') ? path.join(os.homedir(), root.slice(2)) : root);
  for (;;) {
    try {
      const volume = await statfs(directory);
      return volume.bavail * volume.bsize;
    } catch (error) {
      const parent = path.dirname(directory);
      if (parent === directory || !z.object({ code: z.literal('ENOENT') }).safeParse(error).success) return null;
      directory = parent;
    }
  }
};

export function createResourceReader(root: () => Promise<string>) {
  const linux = process.platform === 'linux' ? createLinuxResourceReader() : null;
  let last: { at: number; reading: Promise<Resources> } | undefined;
  let previous: { idle: number; total: number } | undefined;
  const cpu = (cores: number) => {
    if (process.platform !== 'win32') return (os.loadavg()[0] ?? 0) / cores;
    const cpus = os.cpus();
    const current = cpus.reduce((sum, { times }) => ({
      idle: sum.idle + times.idle, total: sum.total + Object.values(times).reduce((a, b) => a + b, 0),
    }), { idle: 0, total: 0 });
    const prior = previous;
    previous = current;
    if (!prior || current.total <= prior.total) return null;
    return Math.max(0, 1 - (current.idle - prior.idle) / (current.total - prior.total)) * cpus.length / cores;
  };
  const read = async (): Promise<Resources> => {
    const cores = Math.max(1, os.availableParallelism());
    const [metrics, diskFree] = await Promise.all([
      linux ? linux((os.loadavg()[0] ?? 0) / cores, cores, performance.now())
        : availableMemory().catch(() => null).then(memoryAvailable => ({ cpuLoad: cpu(cores), memoryAvailable })),
      root().then(diskAvailable).catch(() => null),
    ]);
    return { ...metrics, diskFree };
  };
  return (confirm = false) => {
    const at = Date.now();
    if (confirm || !last || at - last.at >= 2000) last = { at, reading: read() };
    return last.reading;
  };
}

export function headroom(resources?: Resources) {
  const cpu = resources?.cpuLoad ?? null;
  const memory = resources?.memoryAvailable ?? null;
  const disk = resources?.diskFree ?? null;
  const lowDisk = disk !== null && disk < 8 * gb;
  const lowMemory = memory !== null && memory < 4 * gb;
  const busy = cpu !== null && cpu >= .9;
  const unknown = cpu === null || memory === null || disk === null;
  const tier = lowDisk || lowMemory ? 3 : busy ? 2 : unknown ? 1 : 0;
  const score = (cpu === null ? .5 : 1 / (1 + cpu)) * (memory === null ? .5 : Math.min(1, memory / (16 * gb)))
    * (disk === null ? .5 : Math.min(1, disk / (32 * gb)));
  return { tier, score, lowDisk, busy: busy || lowMemory, unknown };
}

export function activityOf(status?: { running?: number | undefined; resources?: Resources | undefined; slots?: { busy: number } } | null) {
  const { lowDisk, busy, unknown } = headroom(status?.resources);
  const running = status?.running ?? status?.slots?.busy;
  if (lowDisk) return { kind: 'disk', bytes: status?.resources?.diskFree };
  if (busy) return { kind: 'busy' };
  if (running) return { kind: 'running', count: running };
  return { kind: unknown || running === undefined ? 'unknown' : 'idle' };
}
