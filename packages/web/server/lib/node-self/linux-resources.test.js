import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import * as resources from './resources.js';
import { createLinuxResourceReader } from './linux-resources.js';

const gib = 1024 ** 3;
const host = { cpuLoad: .1, memoryAvailable: 24 * gib };
async function fixture({ onTestFinished }, files) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'machine-linux-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const put = async (name, value) => {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${value}\n`);
  };
  await put('proc/meminfo', `MemAvailable: ${host.memoryAvailable / 1024} kB`);
  for (const [file, value] of Object.entries(files)) await put(file, value);
  const read = createLinuxResourceReader(root);
  return { put, sample: (at = 0, load = .1) => read(load, 8, at) };
}

it('uses the v2 working set and CPU usage relative to a fractional quota', async context => {
  const { sample, put } = await fixture(context, {
    'proc/self/cgroup': '0::/worker',
    'sys/fs/cgroup/worker/memory.max': 2 * gib,
    'sys/fs/cgroup/worker/memory.current': 2 * gib,
    'sys/fs/cgroup/worker/memory.stat': `file ${gib}\ninactive_file ${gib / 4}`,
    'sys/fs/cgroup/worker/cpu.max': '50000 100000',
    'sys/fs/cgroup/worker/cpu.stat': 'usage_usec 1000',
  });
  expect((await sample()).memoryAvailable).toBe(gib / 4);
  await put('sys/fs/cgroup/worker/cpu.stat', 'usage_usec 951000');
  const result = await sample(2000);
  expect(result.cpuLoad).toBeCloseTo(.95);
  expect(resources.headroom({ ...result, diskFree: 64 * gib }).tier).toBe(3);
  await put('proc/meminfo', 'MemAvailable: 1024 kB');
  expect(await sample(4000, 1.2)).toEqual({ memoryAvailable: 1024 ** 2, cpuLoad: 1.2 });
});

it('uses host readings for unlimited v2 controllers', async context => {
  const { sample } = await fixture(context, {
    'proc/self/cgroup': '0::/', 'sys/fs/cgroup/memory.max': 'max',
    'sys/fs/cgroup/cpu.max': 'max 100000', 'sys/fs/cgroup/memory.current': gib,
  });
  expect(await sample()).toEqual(host);
});

it('uses v1 hierarchical inactive file cache and cpuacct nanoseconds', async context => {
  const { sample, put } = await fixture(context, {
    'proc/self/cgroup': '5:memory:/app\n4:cpu,cpuacct:/app',
    'sys/fs/cgroup/memory/app/memory.limit_in_bytes': gib,
    'sys/fs/cgroup/memory/app/memory.usage_in_bytes': gib,
    'sys/fs/cgroup/memory/app/memory.stat': `inactive_file 10\ntotal_inactive_file ${gib / 2}`,
    'sys/fs/cgroup/cpu,cpuacct/app/cpu.cfs_quota_us': 200000,
    'sys/fs/cgroup/cpu,cpuacct/app/cpu.cfs_period_us': 100000,
    'sys/fs/cgroup/cpu,cpuacct/app/cpuacct.usage': 100,
  });
  await sample();
  await put('sys/fs/cgroup/cpu,cpuacct/app/cpuacct.usage', 4000000100);
  expect(await sample(2000)).toEqual({ cpuLoad: 1, memoryAvailable: gib / 2 });
});

it('keeps host readings without cgroups', async context => {
  const { sample } = await fixture(context, {});
  expect(await sample()).toEqual(host);
});

it('honors an inherited limit on a subtree mount and tolerates missing controller files', async context => {
  const { sample } = await fixture(context, {
    'proc/self/cgroup': '0::/tenant/team/worker',
    'proc/self/mountinfo': '29 26 0:26 /tenant /cg rw - cgroup2 cgroup rw',
    'cg/team/worker/memory.max': 'max',
    'cg/team/memory.max': 2 * gib,
    'cg/team/memory.current': gib,
    'cg/team/cpu.max': '50000 100000',
  });
  expect(await sample()).toEqual({ memoryAvailable: gib, cpuLoad: host.cpuLoad });
});

it('reads separate v1 cpuacct mounts and ignores the unlimited memory sentinel', async context => {
  const { sample, put } = await fixture(context, {
    'proc/self/cgroup': '5:memory:/app\n4:cpu:/app\n3:cpuacct:/account',
    'proc/self/mountinfo': '26 20 0:26 / /cpu rw - cgroup cgroup rw,cpu\n27 20 0:27 / /acct rw - cgroup cgroup rw,cpuacct',
    'sys/fs/cgroup/memory/app/memory.limit_in_bytes': '9223372036854771712',
    'cpu/app/cpu.cfs_quota_us': 100000, 'cpu/app/cpu.cfs_period_us': 100000,
    'acct/account/cpuacct.usage': 0,
  });
  expect(await sample()).toEqual(host);
  await put('acct/account/cpuacct.usage', 1000000000);
  expect(await sample(2000)).toEqual({ ...host, cpuLoad: .5 });
});
