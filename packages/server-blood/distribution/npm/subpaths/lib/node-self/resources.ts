import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createLinuxResourceReader } from './linux-resources.js';

const sample = z.number().finite().nonnegative().nullable().catch(null);
export const resourcesSchema = z.object({ cpuLoad: sample, memoryAvailable: sample, diskFree: sample });
export type Resources = z.infer<typeof resourcesSchema>;
type Health = { tier: number; score: number; lowDisk: boolean; busy: boolean; unknown: boolean };
export const headroom = binding<(resources?: Resources) => Health>('spaces.headroom');
export const activityOf = binding<(status?: { running?: number; resources?: Resources; slots?: { busy: number } } | null) =>
  { kind: 'disk'; bytes: number | null | undefined } | { kind: 'running'; count: number } |
  { kind: 'unknown' | 'idle' | 'busy' }>('spaces.machineActivity');
async function memory() {
  if (process.platform === 'darwin') {
    const { stdout } = await promisify(execFile)('/usr/bin/vm_stat', [], { timeout: 750 });
    const page = /page size of (\d+)/.exec(stdout)?.[1];
    const rows = [...stdout.matchAll(/^Pages (?:free|inactive|speculative):\s+(\d+)/gm)];
    if (page && rows.length === 3) return Number(page) * rows.reduce((sum, row) => sum + Number(row[1]), 0);
  }
  return os.freemem();
}
async function disk(root: string) {
  let dir = path.resolve(root === '~' ? os.homedir() : root.startsWith('~/') ? path.join(os.homedir(), root.slice(2)) : root);
  for (;;) {
    try {
      const { bavail, bsize } = await statfs(dir);
      return bavail * bsize;
    } catch (error) {
      const parent = path.dirname(dir);
      if (parent === dir || !z.object({ code: z.literal('ENOENT') }).safeParse(error).success) return null;
      dir = parent;
    }
  }
}
export function createResourceReader(root: () => Promise<string>) {
  const linux = process.platform === 'linux' ? createLinuxResourceReader() : null;
  let cache: { at: number; promise: Promise<Resources> } | undefined;
  let previous: { total: number; idle: number } | undefined;
  function load(cores: number) {
    if (process.platform !== 'win32') return (os.loadavg()[0] ?? 0) / cores;
    const cpus = os.cpus();
    const last = previous;
    let total = 0;
    let idle = 0;
    for (const { times } of cpus) {
      idle += times.idle;
      total += Object.values(times).reduce((a, b) => a + b, 0);
    }
    previous = { total, idle };
    if (!last || total <= last.total) return null;
    return Math.max(0, 1 - (idle - last.idle) / (total - last.total)) * cpus.length / cores;
  }
  async function measure() {
    const cores = Math.max(1, os.availableParallelism());
    const [metrics, diskFree] = await Promise.all([
      linux ? linux((os.loadavg()[0] ?? 0) / cores, cores, performance.now())
        : memory().catch(() => null).then(memoryAvailable => ({ cpuLoad: load(cores), memoryAvailable })),
      root().then(disk).catch(() => null),
    ]);
    return { ...metrics, diskFree };
  }
  return (confirm = false) => {
    const at = Date.now();
    if (!cache || confirm || at - cache.at >= 2000) cache = { at, promise: measure() };
    return cache.promise;
  };
}
