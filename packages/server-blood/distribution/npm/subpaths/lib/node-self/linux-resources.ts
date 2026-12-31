import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';

const read = (...parts: string[]) => readFile(join(...parts), 'utf8').then(text => text.trim(), () => '');
const numeric = (text?: string) => text && /^\d+$/.test(text) && Number.isFinite(Number(text)) ? Number(text) : null;
type Group = { path: string; v2: boolean };
async function groups(root: string) {
  const [membership, mounts] = await Promise.all([read(root, 'proc/self/cgroup'), read(root, 'proc/self/mountinfo')]);
  const controllers = new Map<string, string>();
  for (const match of membership.matchAll(/^\d+:([^:]*):(\/.*)$/gm)) {
    if (match[2]) for (const name of (match[1] ?? '').split(',')) controllers.set(name, match[2]);
  }
  function chain(name: string): Group[] {
    const v2 = !controllers.has(name);
    const member = controllers.get(v2 ? '' : name);
    if (!member) return [];
    const combined = !mounts && name !== 'memory' && membership.match(/^\d+:(cpu,cpuacct|cpuacct,cpu):/m)?.[1];
    let mount = v2 ? '/sys/fs/cgroup' : `/sys/fs/cgroup/${combined || name}`;
    let prefix = '/';
    for (const row of mounts.split('\n')) {
      const [left, right] = row.split(' - ');
      const [type, , flags] = right?.split(' ') ?? [];
      if (v2 ? type !== 'cgroup2' : type !== 'cgroup' || !flags?.split(',').includes(name)) continue;
      const [, , , base, folder] = left?.split(' ') ?? [];
      if (!base || !folder) continue;
      prefix = base.replaceAll('\\040', ' ');
      mount = folder.replaceAll('\\040', ' ');
      break;
    }
    const child = member === prefix || member.startsWith(`${prefix}/`) ? member.slice(prefix.length) : member;
    const levels = posix.resolve('/', child).split('/').filter(Boolean);
    const paths: Group[] = [];
    do { paths.push({ path: join(root, mount, ...levels), v2 }); } while (levels.pop());
    return paths;
  }
  return { ram: chain('memory'), cpu: chain('cpu'), usage: chain('cpuacct') };
}
async function available({ path, v2 }: Group) {
  const limit = numeric(await read(path, v2 ? 'memory.max' : 'memory.limit_in_bytes'));
  if (limit === null || limit >= 2 ** 60) return Infinity;
  const [used, stats] = await Promise.all([read(path, v2 ? 'memory.current' : 'memory.usage_in_bytes'), read(path, 'memory.stat')]);
  const reclaim = numeric(/^total_inactive_file\s+(\d+)/m.exec(stats)?.[1]) ?? numeric(/^inactive_file\s+(\d+)/m.exec(stats)?.[1]) ?? 0;
  return Math.max(0, limit - Math.max(0, (numeric(used) ?? 0) - reclaim));
}
export function createLinuxResourceReader(root = '/') {
  let hierarchy: ReturnType<typeof groups> | undefined;
  const prior = new Map<string, { at: number; used: number }>();
  return async (cpuLoad: number, cores: number, now: number) => {
    const [{ ram, cpu, usage }, info] = await Promise.all([hierarchy ??= groups(root), read(root, 'proc/meminfo')]);
    const kb = /^MemAvailable:\s+(\d+)/m.exec(info)?.[1];
    const [memory, loads] = await Promise.all([Promise.all(ram.map(available)), Promise.all(cpu.map(async ({ path, v2 }, i) => {
      const values = v2 ? (await read(path, 'cpu.max')).split(/\s+/)
        : await Promise.all([read(path, 'cpu.cfs_quota_us'), read(path, 'cpu.cfs_period_us')]);
      const quota = numeric(values[0]);
      const period = numeric(values[1]);
      if (!quota || !period) return 0;
      const key = v2 ? path : usage[i]?.path ?? path;
      const raw = await read(key, v2 ? 'cpu.stat' : 'cpuacct.usage');
      const ticks = numeric(v2 ? /^usage_usec\s+(\d+)/m.exec(raw)?.[1] : raw);
      if (ticks === null) return 0;
      const used = ticks / (v2 ? 1000 : 1000000);
      const last = prior.get(key);
      prior.set(key, { used, at: now });
      if (!last || now <= last.at || used < last.used) return 0;
      return (used - last.used) / (now - last.at) / Math.min(cores, quota / period);
    }))]);
    const bytes = Math.min(kb ? Number(kb) * 1024 : Infinity, ...memory);
    return { cpuLoad: Math.max(cpuLoad, ...loads), memoryAvailable: Number.isFinite(bytes) ? bytes : null };
  };
}
