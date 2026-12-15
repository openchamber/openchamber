import type { LeadJournal } from './journal.js';
import type { summarizeRun } from '../workflows/engine/report.js';

type Remote = {
  born?: number | undefined;
  nodeId: string; sessionId: string; parentSessionId: string;
  name?: string | undefined; title?: string | undefined; pool?: string | undefined;
  settled: boolean; tokens?: number | undefined; cost?: number | undefined;
};
export function createRoster(journal: LeadJournal, changed: (owner: string) => void) {
  const db = journal.database;
  const active = new Map<string, Map<string, number>>();
  const observed = new Set<string>();
  const parents = new Map<string, string>();
  const restore = () => {
    for (const row of db().all('SELECT member,parent FROM lead_workers WHERE settled=0')) {
      parents.set(String(row.member), String(row.parent));
    }
  };
  let connected = false;
  const record = (owner: string, entry: Remote) => {
    const key = `${entry.nodeId}:${entry.sessionId}`;
    parents.set(key, entry.parentSessionId);
    db().run(`INSERT INTO lead_workers(owner,member,parent,session,machine,title,pool,settled,tokens,cost,born)
      VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner,member) DO UPDATE SET
      born=COALESCE(lead_workers.born,excluded.born),
      parent=excluded.parent, machine=COALESCE(?,lead_workers.machine),title=COALESCE(excluded.title,lead_workers.title),
      pool=COALESCE(excluded.pool,lead_workers.pool), settled=excluded.settled,
      tokens=COALESCE(excluded.tokens,lead_workers.tokens),cost=COALESCE(excluded.cost,lead_workers.cost)`,
    [owner, key, entry.parentSessionId, entry.sessionId, entry.name ?? entry.nodeId, entry.title ?? null,
      entry.pool ?? null, Number(entry.settled), entry.tokens ?? null, entry.cost ?? null, entry.born ?? null, entry.name ?? null]);
  };
  const workflow = (owner: string, run: ReturnType<typeof summarizeRun>) => {
    if (!run.parentSessionId) return;
    for (const agent of run.agents) {
      if (!agent.machine || !agent.sessionId) continue;
      const usage = agent.usage;
      record(owner, {
        sessionId: agent.sessionId, nodeId: agent.machine.id, name: agent.machine.name,
        parentSessionId: run.parentSessionId, title: agent.label, settled: Boolean(agent.endedAt),
        born: agent.startedAt ?? undefined,
        tokens: usage ? usage.input + usage.output + usage.reasoning + usage.cacheRead + usage.cacheWrite : undefined,
        cost: usage?.cost,
      });
    }
  };
  const checkpoint = (owner: string, member: string, started: number, ended: number) => {
    if (ended > started) db().run(`INSERT INTO lead_intervals VALUES(?,?,?,?)
      ON CONFLICT(owner,member,started) DO UPDATE SET ended=MAX(ended,excluded.ended)`, [owner, member, started, ended]);
  };
  const transition = (owner: string, key: string, running: boolean) => {
    const group = active.get(owner) ?? new Map<string, number>();
    const since = group.get(key);
    if (running === (since !== undefined)) return;
    if (since === undefined) {
      group.set(key, Date.now());
      active.set(owner, group);
    } else {
      group.delete(key);
      if (!group.size) active.delete(owner);
      checkpoint(owner, key, since, Date.now());
    }
    if (!key.startsWith('pool:')) changed(owner);
  };
  const flush = (owner: string) => {
    const now = Date.now();
    for (const [key, since] of active.get(owner) ?? []) checkpoint(owner, key, since, now);
  };
  const pause = (owner: string) => {
    flush(owner);
    if (active.delete(owner)) changed(owner);
  };
  const disconnect = () => {
    connected = false;
    observed.clear();
    for (const owner of active.keys()) pause(owner);
  };
  return {
    record, workflow, transition, flush, pause, disconnect, restore,
    finish: (owner: string, key: string) => { db().run('UPDATE lead_workers SET settled=1 WHERE owner=? AND member=?', [owner, key]); },
    live: (owner: string) => active.get(owner) ?? new Map<string, number>(),
    ready: () => { connected = true; },
    hasSnapshot: () => connected,
    observe: (key: string) => { observed.add(key); },
    known: (key: string) => observed.has(key) || (connected && !key.includes(':')),
    parent: (key: string) => parents.get(key),
    drop: (node: string) => {
      for (const key of observed) if (key.startsWith(`${node}:`)) observed.delete(key);
    },
  };
}
