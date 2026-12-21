import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import type { MemoryEntry } from '../../../agent-memory/contracts.js';
import { gitIdentityIdOf } from '../../../project-identity/identity.js';
import type { ProjectContext, ProjectNote, PublicPlan, ReadPlan } from '../../../project-context/contracts.js';
import type { ScheduledTask } from '../../../projects/contracts.js';
import { check, eventually, startStand, type StandInstance } from '../stand.js';

const remote = 'github.com/example/account-sync-knowledge';
const scope = gitIdentityIdOf(remote, '');
const initialPlan = '# Checklist\n\nFirst paragraph.\n\nLast paragraph.\n';
const kindsPath = '/api/openchamber-account/sync/kinds';
const conflictPath = '/api/openchamber-account/sync/plan-conflict';

const attach = async (instance: StandInstance) => {
  const projectPath = path.join(instance.home, 'checkout');
  await fs.mkdir(projectPath, { recursive: true });
  execFileSync('git', ['init', '-q', projectPath]);
  execFileSync('git', ['-C', projectPath, 'remote', 'add', 'origin', `https://${remote}.git`]);
  const { settings: { activeProjectId } } = await instance.api<{ settings: { activeProjectId: string } }>('/api/openchamber/directory', { body: { path: projectPath } });
  if (!activeProjectId) throw new Error('Project registration did not return an id');
  return { context: `/api/project-context/${activeProjectId}`, tasks: `/api/projects/${activeProjectId}/scheduled-tasks` };
};
const kinds = (instance: StandInstance, enabled: boolean) => instance.api(kindsPath, { method: 'PUT', body: { plans: enabled, notes: enabled } });
const getContext = (instance: StandInstance, route: string) => instance.api<ProjectContext>(route);
const makeNote = async (instance: StandInstance, context: string, body: string) =>
  (await instance.api<{ note: ProjectNote }>(`${context}/notes`, { body: { body } })).note;
const putPlan = (instance: StandInstance, route: string, raw: string) => instance.api(route, { method: 'PUT', body: { raw } });
const tasks = async (instance: StandInstance, route: string) => (await instance.api<{ tasks: ScheduledTask[] }>(route)).tasks;

const stand = await startStand();
try {
  const [a, b] = stand.instances;
  if (!a || !b) throw new Error('Expected two machines');
  const left = await attach(a);
  const first = await makeNote(a, left.context, 'First note');
  const second = await makeNote(a, left.context, 'Second note');
  await a.syncNow('notes');
  await b.syncNow('notes');
  const readNotesStatus = () => b.api<{ status: { namespaces: { notes: { deferred: unknown[] } } } }>('/api/openchamber-account/sync/status');
  check((await readNotesStatus()).status.namespaces.notes.deferred.length === 2, 'notes defer when the matching checkout is missing');
  const right = await attach(b);
  await eventually(async () => (await getContext(b, right.context)).notes.length === 2, 'registering a checkout with the same remote applies deferred notes');

  await kinds(a, false);
  await kinds(b, false);
  await a.api(`${left.context}/notes/${first.id}`, { method: 'PATCH', body: { body: 'First from A' } });
  await b.api(`${right.context}/notes/${second.id}`, { method: 'PATCH', body: { body: 'Second from B' } });
  await kinds(a, true);
  await a.syncNow('notes');
  await kinds(b, true);
  await b.syncNow('notes');
  await a.syncNow('notes');
  const bodies = async (instance: StandInstance, route: string) => (await getContext(instance, route)).notes.map(({ body }) => body).sort().join('|');
  check(await bodies(a, left.context) === 'First from A|Second from B' && await bodies(b, right.context) === 'First from A|Second from B', 'offline edits to separate notes converge');
  await b.api(`${right.context}/notes/${second.id}`, { method: 'DELETE' });
  await b.syncNow('notes');
  await a.syncNow('notes');
  check((await getContext(a, left.context)).notes.every(({ id }) => id !== second.id), 'note deletion syncs back');

  const memory: MemoryEntry = { id: 'preserved-memory-id', title: 'Build', body: 'Use the default target', type: 'fact', createdAt: 1, updatedAt: 1 };
  await a.api('/api/config/settings', { method: 'PUT', body: { agentMemoryToolEnabled: true } });
  await b.api('/api/config/settings', { method: 'PUT', body: { agentMemoryToolEnabled: true } });
  await fs.writeFile(path.join(a.dataDir, 'memory.json'), JSON.stringify({ version: 1, entries: [memory] }));
  const memoryQuery = { scope: 'global' };
  const memoryRoute = `/api/agent-memory/${memory.id}`;
  await a.api(memoryRoute, { method: 'PATCH', query: memoryQuery, body: { body: 'Use the faster target' } });
  await a.syncNow('memory');
  await b.syncNow('memory');
  const readMemory = (instance: StandInstance) => instance.api<{ entries: MemoryEntry[] }>('/api/agent-memory', { query: memoryQuery });
  const [storedMemory] = (await readMemory(b)).entries;
  check(storedMemory?.id === memory.id && storedMemory.body === 'Use the faster target' && storedMemory.createdAt === 1, 'memory arrives with its original id and creation time');
  await b.api(memoryRoute, { method: 'DELETE', query: memoryQuery });
  await b.syncNow('memory');
  await a.syncNow('memory');
  check((await readMemory(a)).entries.length === 0, 'memory deletion syncs back');

  const { plan } = await a.api<{ plan: PublicPlan }>(`${left.context}/plans`, { body: { title: 'Checklist', body: 'First paragraph.\n\nLast paragraph.' } });
  const leftPlan = `${left.context}/plans/${plan.id}`;
  const rightPlan = `${right.context}/plans/${plan.id}`;
  await putPlan(a, leftPlan, initialPlan);
  await a.syncNow('plans');
  await b.syncNow('plans');
  check((await b.api<ReadPlan>(rightPlan)).raw === initialPlan, 'personal plan body and id sync through the plan routes');

  const todoRoute = `${left.context}/todos`;
  await a.api(todoRoute, { body: { id: 'first', text: 'First task', planId: plan.id } });
  await a.api(todoRoute, { body: { id: 'second', text: 'Second task', planId: plan.id, dependsOn: ['first'] } });
  await a.syncNow('todos');
  await b.syncNow('todos');
  await eventually(async () => (await getContext(b, right.context)).todos.some(({ dependsOn }) => dependsOn?.[0] === 'first'), 'todos keep ids and plan dependencies');
  await b.api(`${right.context}/todos/second`, { method: 'PATCH', body: { completed: true } });
  await b.syncNow('todos');
  await a.syncNow('todos');
  check((await getContext(a, left.context)).todos.some(({ id, completed }) => id === 'second' && completed), 'todo edit syncs back');
  await b.api(`${right.context}/todos/second`, { method: 'DELETE' });
  await b.syncNow('todos');
  await a.syncNow('todos');
  check((await getContext(a, left.context)).todos.every(({ id }) => id !== 'second'), 'todo deletion syncs back');

  await kinds(a, false);
  await kinds(b, false);
  const top = initialPlan.replace('First paragraph.', 'First edit by A.');
  const merged = top.replace('Last paragraph.', 'Last edit by B.');
  await putPlan(a, leftPlan, top);
  await putPlan(b, rightPlan, initialPlan.replace('Last paragraph.', 'Last edit by B.'));
  await kinds(a, true);
  await a.syncNow('plans');
  await kinds(b, true);
  await b.syncNow('plans');
  await a.syncNow('plans');
  check((await a.api<ReadPlan>(leftPlan)).raw === merged && (await b.api<ReadPlan>(rightPlan)).raw === merged, 'edits to separate plan paragraphs merge');

  await kinds(a, false);
  await kinds(b, false);
  await putPlan(a, leftPlan, merged.replace('First edit by A.', 'Choice A.'));
  await putPlan(b, rightPlan, merged.replace('First edit by A.', 'Choice B.'));
  await kinds(a, true);
  await a.syncNow('plans');
  await kinds(b, true);
  await b.syncNow('plans');
  const conflict = await b.api<{ token: string; chunks: { type: string; local?: string[]; remote?: string[] }[] }>(conflictPath, { query: { key: `${scope}/${plan.id}` } });
  const blocks = conflict.chunks.filter(({ type }) => type === 'conflict');
  check(blocks.length === 1 && blocks[0]?.local?.join('') === 'Choice B.\n' && blocks[0]?.remote?.join('') === 'Choice A.\n', 'the plan picker gets a single conflicting fragment');
  const chosen = merged.replace('First edit by A.', 'Choice B.');
  await putPlan(b, rightPlan, chosen);
  await b.api('/api/openchamber-account/sync/resolve', { body: { namespace: 'plans', key: `${scope}/${plan.id}`, token: conflict.token } });
  await eventually(async () => (await a.api<ReadPlan>(leftPlan)).raw === chosen, 'keeping the local fragment and resolving reaches both servers');

  const definition = { name: 'Report', schedule: { kind: 'daily', times: ['23:00'], timezone: 'UTC' }, execution: { prompt: 'Summarize changes', useDefaults: true } };
  const { task } = await a.api<{ task: ScheduledTask }>(left.tasks, { method: 'PUT', body: { task: definition } });
  await a.syncNow('tasks');
  await b.syncNow('tasks');
  check((await tasks(b, right.tasks)).some(({ id, enabled, runsOn }) => id === task.id && !enabled && runsOn === a.deviceId), 'authored task arrives disabled on the other device');
  await b.api(right.tasks, { method: 'PUT', body: { task: { ...definition, id: task.id, enabled: true } } });
  await b.syncNow('tasks');
  await a.syncNow('tasks');
  check((await tasks(a, left.tasks)).some(({ id, enabled, runsOn }) => id === task.id && !enabled && runsOn === b.deviceId), 'enabling the other device transfers ownership and disables the old copy');
  await b.api(`${right.tasks}/${task.id}`, { method: 'DELETE' });
  await b.syncNow('tasks');
  await a.syncNow('tasks');
  check((await tasks(a, left.tasks)).every(({ id }) => id !== task.id), 'task deletion syncs back');

  const relative = '.agents/loops/report.md';
  const loopFile = path.join(a.home, relative);
  const loop = '---\nname: Watched loop\nschedule: "0 0 * * *"\nmodel: provider/model\nenabled: true\n---\nSummarize the changes.\n';
  await fs.mkdir(path.dirname(loopFile), { recursive: true });
  await fs.writeFile(loopFile, loop);
  await eventually(async () => (await tasks(b, right.tasks)).some(({ name, enabled }) => name === 'Watched loop' && !enabled), 'an editor-created loop syncs through the watcher and arrives paused', 35_000);
  await fs.writeFile(loopFile, loop.replace('Summarize the changes.', 'Summarize the tests.'));
  await eventually(async () => (await tasks(b, right.tasks)).some(({ execution }) => execution.prompt === 'Summarize the tests.'), 'an editor change to a loop reaches the other server', 35_000);
  await fs.writeFile(loopFile, Buffer.alloc(6_000_000, 'x'));
  await eventually(async () => {
    const status = await a.api<{ status: { namespaces: { tasks: { skipped: { key: string }[] } } } }>('/api/openchamber-account/sync/status');
    return status.status.namespaces.tasks.skipped.some(({ key }) => key === 'loops/report.md');
  }, 'a 6 MB loop is listed as skipped', 35_000);
  const editedPlan = chosen.replace('Last edit by B.', 'Edited outside the app.');
  await fs.writeFile(path.join(a.dataDir, 'projects', scope, 'plans', plan.file), editedPlan);
  await eventually(async () => (await b.api<ReadPlan>(rightPlan)).raw === editedPlan, 'an editor change to a personal plan syncs when the server is idle', 90_000);
  await b.api(rightPlan, { method: 'DELETE' });
  await b.syncNow('plans');
  await a.syncNow('plans');
  check((await getContext(a, left.context)).plans.every(({ id }) => id !== plan.id), 'plan deletion syncs back');

  const savedWhileStopped = { ...memory, id: 'memory-before-start', title: 'Existing memory' };
  await fs.writeFile(path.join(a.dataDir, 'memory.json'), JSON.stringify({ version: 1, entries: [savedWhileStopped] }));
  await a.restart();
  await eventually(async () => (await readMemory(b)).entries.some(({ id }) => id === savedWhileStopped.id), 'startup uploads existing memory at idle without another edit', 90_000);
} finally {
  await stand.stop();
}

const managed = await startStand({ instances: 1, extraEnv: { OPENCHAMBER_ENTERPRISE_MODE: '1' } });
try {
  const [instance] = managed.instances;
  if (!instance) throw new Error('Expected one managed machine');
  await instance.syncNow();
  const result = await instance.api<{ status: { namespaces: Record<string, { state: string }> } }>('/api/openchamber-account/sync/status');
  check(['memory', 'notes', 'todos', 'plans', 'tasks'].every((name) => result.status.namespaces[name]?.state === 'blocked-by-policy'), 'enterprise policy blocks knowledge egress');
} finally {
  await managed.stop();
}
