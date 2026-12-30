import { readFile } from 'node:fs/promises';
import path from 'node:path';

const text = (file: string) => readFile(file, 'utf8').then(value => value.trim(), () => '');
const number = (value?: string) => value && /^\d+$/.test(value) && Number.isFinite(Number(value)) ? Number(value) : null;

interface Level {
  directory: string;
  unified: boolean;
}

async function hierarchy(root: string) {
  const [membership, mounts] = await Promise.all([
    text(path.join(root, 'proc/self/cgroup')), text(path.join(root, 'proc/self/mountinfo')),
  ]);
  const controllers = new Map<string, string>();
  for (const line of membership.split('\n')) {
    const match = /^\d+:([^:]*):(\/.*)$/.exec(line);
    if (!match?.[2]) continue;
    for (const name of (match[1] ?? '').split(',')) controllers.set(name, match[2]);
  }
  const levels = (controller: string): Level[] => {
    const unified = !controllers.has(controller);
    const group = controllers.get(unified ? '' : controller);
    if (!group) return [];
    let mount = unified ? '/sys/fs/cgroup' : `/sys/fs/cgroup/${controller}`;
    let prefix = '/';
    for (const line of mounts.split('\n')) {
      const [before, after] = line.split(' - ');
      const [type, , options] = after?.split(' ') ?? [];
      if (unified ? type !== 'cgroup2' : type !== 'cgroup' || !options?.split(',').includes(controller)) continue;
      const fields = before?.split(' ');
      if (!fields?.[3] || !fields[4]) continue;
      mount = fields[4].replaceAll('\\040', ' ');
      prefix = fields[3].replaceAll('\\040', ' ');
      break;
    }
    if (!unified && !mounts && (controller === 'cpu' || controller === 'cpuacct')) {
      const combined = membership.match(/^\d+:(cpu,cpuacct|cpuacct,cpu):/m)?.[1];
      if (combined) mount = `/sys/fs/cgroup/${combined}`;
    }
    const relative = group === prefix ? '/' : group.startsWith(`${prefix}/`) ? group.slice(prefix.length) : group;
    const parts = path.posix.resolve('/', relative).split('/').filter(Boolean);
    const result: Level[] = [];
    for (let length = parts.length; length >= 0; length--) {
      result.push({ directory: path.join(root, mount, ...parts.slice(0, length)), unified });
    }
    return result;
  };
  return { memory: levels('memory'), cpu: levels('cpu'), accounting: levels('cpuacct') };
}

async function memoryAt({ directory, unified }: Level) {
  const limit = number(await text(path.join(directory, unified ? 'memory.max' : 'memory.limit_in_bytes')));
  if (limit === null || limit >= 2 ** 60) return null;
  const [usage, stat] = await Promise.all([
    text(path.join(directory, unified ? 'memory.current' : 'memory.usage_in_bytes')),
    text(path.join(directory, 'memory.stat')),
  ]);
  const inactive = number(/^total_inactive_file\s+(\d+)/m.exec(stat)?.[1]) ?? number(/^inactive_file\s+(\d+)/m.exec(stat)?.[1]) ?? 0;
  const workingSet = Math.max(0, (number(usage) ?? 0) - inactive);
  return Math.max(0, limit - workingSet);
}

async function quotaAt({ directory, unified }: Level) {
  const [quota, period] = unified ? (await text(path.join(directory, 'cpu.max'))).split(/\s+/) : await Promise.all([
    text(path.join(directory, 'cpu.cfs_quota_us')), text(path.join(directory, 'cpu.cfs_period_us')),
  ]);
  const budget = number(quota);
  const interval = number(period);
  return budget && interval ? budget / interval : null;
}

export function createLinuxResourceReader(root = '/') {
  let groups: ReturnType<typeof hierarchy> | undefined;
  const previous = new Map<string, { at: number; usage: number }>();
  return async (cpuLoad: number, cores: number, now: number) => {
    const [{ memory, cpu, accounting }, info] = await Promise.all([
      groups ??= hierarchy(root), text(path.join(root, 'proc/meminfo')),
    ]);
    const kb = /^MemAvailable:\s+(\d+)/m.exec(info)?.[1];
    const [available, loads] = await Promise.all([
      Promise.all(memory.map(memoryAt)),
      Promise.all(cpu.map(async (level, index) => {
        const quota = await quotaAt(level);
        if (!quota) return 0;
        const directory = level.unified ? level.directory : accounting[index]?.directory ?? level.directory;
        const raw = await text(path.join(directory, level.unified ? 'cpu.stat' : 'cpuacct.usage'));
        const value = number(level.unified ? /^usage_usec\s+(\d+)/m.exec(raw)?.[1] : raw);
        if (value === null) return 0;
        const usage = value / (level.unified ? 1000 : 1_000_000);
        const last = previous.get(directory);
        previous.set(directory, { at: now, usage });
        if (!last || now <= last.at || usage < last.usage) return 0;
        return (usage - last.usage) / (now - last.at) / Math.min(cores, quota);
      })),
    ]);
    const memoryAvailable = Math.min(kb ? Number(kb) * 1024 : Infinity, ...available.map(bytes => bytes ?? Infinity));
    return { cpuLoad: Math.max(cpuLoad, ...loads), memoryAvailable: Number.isFinite(memoryAvailable) ? memoryAvailable : null };
  };
}
