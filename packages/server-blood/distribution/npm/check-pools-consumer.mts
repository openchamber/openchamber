import { assignment, readWorkerReport, unitResult, poolSchema, workerReport, type Pool, type Item } from '@openchamber/web/server/lib/pools/contracts.js';
import { coordinatorTask, members, resultText } from '@openchamber/web/server/lib/pools/coordinator.js';
import { composeResult, manualBatches, unitStatus } from '@openchamber/web/server/lib/pools/unit-result.js';
import { allParked, checkWait, memberResult, observeMember } from '@openchamber/web/server/lib/pools/member-wait.js';
import { poolStatus } from '@openchamber/web/server/lib/pools/status.js';
import { workerPermissions } from '@openchamber/web/server/lib/pools/worker-policy.js';
import { PeerCheck, peerMessage, sendMessage } from '@openchamber/web/server/lib/pools/messaging.js';
import { createPoolRuntime } from '@openchamber/web/server/lib/pools/runtime.js';
import { createPoolServer } from '@openchamber/web/server/lib/pools/server.js';
import { createWorkerAccess } from '@openchamber/web/server/lib/pools/worker-access.js';
import { createPoolStore } from '@openchamber/web/server/lib/pools/store.js';
import { publishTeam, teamFacts } from '@openchamber/web/server/lib/pools/knowledge.js';
import { planChanges } from '@openchamber/web/server/lib/pools/plan-changes.js';
import { namePool } from '@openchamber/web/server/lib/pools/titles.js';
import { dependenciesFor } from '@openchamber/web/server/lib/pools/dependencies.js';
import { projection } from '@openchamber/web/server/lib/pools/projection.js';
import { queueText } from '@openchamber/web/server/lib/pools/queue-reasons.js';
import { composeRecords } from '@openchamber/web/server/lib/pools/record-result.js';

export function consume(raw: Parameters<typeof readWorkerReport>[0], store: ReturnType<typeof createPoolStore>, db: Parameters<typeof teamFacts>[0]) {
  const pool: Pool = namePool(poolSchema.parse(raw));
  const boss: Item | undefined = coordinatorTask(pool);
  const request = assignment.parse(raw);
  const result = composeResult(pool) ?? unitResult.parse(raw);
  const verdict: string = resultText(result);
  const { tasks } = workerReport.parse(raw);
  for (const { input } of planChanges(pool, tasks ?? [])) input.dependsOn.push('key');
  const status = poolStatus(pool, [], (id, node) => ({ tokens: id.length + (node?.length ?? 0) }), Date.now());
  const capacity: number = status.free;
  const lines = status.tasks.map(row => queueText(row.reasons ?? []));
  if (boss?.attempt) {
    observeMember(boss.attempt, 'job');
    const note: string | undefined = memberResult(pool, boss.attempt);
    checkWait(pool, boss, dependenciesFor(pool, boss));
    publishTeam(db, pool, boss, 'note', note ?? verdict);
    const peer = peerMessage(store, pool, boss, 'other', verdict, saved => { saved.revision++; }, new Map());
    if (peer instanceof PeerCheck) lines.push(peer.node);
    sendMessage(pool, { to: { task: 'member' }, text: verdict }, boss);
  }
  return { request, capacity, lines, status: unitStatus(pool, status), batches: manualBatches(pool),
    parked: allParked(members(pool)), rules: workerPermissions(workerPermissions([])),
    facts: teamFacts(db, pool.owner), projection: projection(pool), records: composeRecords(pool.tasks) };
}

export async function run(options: Parameters<typeof createPoolRuntime>[0], ...parts: Parameters<typeof createPoolServer>) {
  const runtime = createPoolRuntime({ ...options, unanswered: async session => session ? 'busy' : false, ownerBusy: async () => false });
  const server = createPoolServer(...parts);
  const answer = await server.executeAction('squad.status', { squadId: 'squad_one' }, 'ses');
  const [first] = runtime.list('ses');
  const waiting: number | undefined = first?.queued;
  const { squads, followUps } = runtime.squads('ses');
  const free: number = squads.reduce((sum, { status }) => sum + status.free, 0);
  const missing = Array.from(followUps, id => id.length);
  const access: ReturnType<typeof createWorkerAccess> = createWorkerAccess({ ...options, store: createPoolStore(options.dataDir), wake: runtime.wake,
    status: (pool, plans) => poolStatus(pool, plans, () => null, Date.now()) });
  const page = await access.workerAction('ses', 'pool_one', 'squad.status', {}, { nodeId: 'n', key: 'a', fence: 'f' });
  const tasks = page instanceof Object && 'tasks' in page ? page.tasks.map(task => task.key) : [];
  runtime.observeRemote('pool_one', 'ses', 'idle', { nodeId: 'n', key: 'a', fence: 'f' });
  const busy: boolean = runtime.work('ses', ['squad_one#1']).busy;
  const claim: string | undefined = server.mailbox.poolOf('ses');
  const nodes: Set<string> = await server.pendingWorkflowNodes();
  runtime.shutdown();
  await server.shutdown();
  return { answer, waiting, free, missing, tasks, busy, claim, nodes, coordinating: runtime.coordinating('pool_one', 'ses') };
}
