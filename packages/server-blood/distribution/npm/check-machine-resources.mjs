import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const root = await mkdtemp(join(tmpdir(), 'resource-'));
const load = file => import(pathToFileURL(file));
async function exercise(file) {
  const { createLinuxResourceReader } = await load(file('node-self/linux-resources'));
  const { headroom, activityOf, resourcesSchema, createResourceReader } = await load(file('node-self/resources'));
  const { createPendingStarts } = await load(file('node-self/pending-starts'));
  const { automaticTargetError, rejectAutomaticTarget } = await load(file('nodes/agent-target'));
  assert.throws(() => rejectAutomaticTarget({ kind: 'auto' }, ' here'), { message: automaticTargetError + ' here' });
  let now = 0;
  const starts = createPendingStarts({ now: () => now, holdMs: 20 });
  const [one, two] = await Promise.all([starts.reserve(), starts.reserve()]);
  one.bind('s');
  assert.equal(starts.outstanding(new Set(['s'])), 1);
  two.release();
  await starts.reserve();
  now = 20;
  assert.equal(starts.outstanding(new Set()), 0);
  const write = async (name, text) => writeFile(join(root, name), text);
  await mkdir(join(root, 'proc/self'), { recursive: true });
  await mkdir(join(root, 'cg/child'), { recursive: true });
  await write('proc/self/cgroup', '0::/tenant/child\n');
  await write('proc/self/mountinfo', '10 9 0:12 /tenant /cg rw - cgroup2 cgroup rw');
  await write('proc/meminfo', 'MemAvailable: 9999 kB');
  await write('cg/memory.max', '10000');
  await write('cg/memory.current', '3000');
  await write('cg/memory.stat', 'inactive_file 500');
  await write('cg/child/cpu.max', '50000 100000');
  await write('cg/child/cpu.stat', 'usage_usec 200000');
  const sample = createLinuxResourceReader(root);
  assert.deepEqual(await sample(0, 4, 0), { cpuLoad: 0, memoryAvailable: 7500 });
  await write('cg/child/cpu.stat', 'usage_usec 700000');
  assert.equal((await sample(0, 4, 1000)).cpuLoad, 1);
  const reader = createResourceReader(async () => join(root, 'missing'));
  const first = reader();
  assert.equal(first, reader());
  assert.notEqual(first, reader(true));
  assert.equal(typeof (await first).diskFree, 'number');
  await reader();
  const gb = 1024 ** 3;
  return [[0, 4, 8], [0.9, 20, 40], [0.5, 3, 5], [0, 3, 8], [-1, 0, 40], [null, null, null]].map(([cpuLoad, ram, disk]) => {
    const resources = resourcesSchema.parse({ cpuLoad, memoryAvailable: ram === null ? null : ram * gb, diskFree: disk === null ? null : disk * gb });
    return [headroom(resources), activityOf({ resources, slots: { busy: 1 } }), activityOf({ resources, running: 0 })];
  });
}
try {
  const installed = name => require.resolve(`@openchamber/web/server/lib/${name}.js`);
  const target = await load(resolve(installed('nodes/agent-target'), '../../../work-target.js'));
  const auto = { kind: 'auto' };
  assert.deepEqual(target.parseWorkTarget(auto), auto);
  assert.throws(() => target.parseAgentWorkTarget(auto), /not available to agents/);
  assert.deepEqual(target.parseAgentWorkTarget({ kind: 'node', node: ' demo ' }), { kind: 'node', node: 'demo' });
  const { createSlotReservations } = await load(installed('node-self/slots'));
  const slots = createSlotReservations();
  await assert.rejects(slots.reserve(async () => ({ free: 0, total: 1 })), { code: 'no_free_slot' });
  const reservation = await slots.reserve(async () => ({ free: 1, total: 1 }));
  reservation.bind('s');
  assert.equal(slots.outstanding(new Set(['s'])), 0);
  assert.deepEqual(await exercise(installed), await exercise(name => resolve(reference, `lib/${name}.js`)));
  console.log('Legacy slots and targets, agent refusal, pending starts, cgroup hierarchy, pressure and cache identity match');
} finally { await rm(root, { force: true, recursive: true }); }
