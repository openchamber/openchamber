import type { Interval } from './assignments.js';
import type { LeadJournal } from './journal.js';

const sessionKey = (key: string) => key.replace(/^job:/, '');

export function intervalIndex(journal: LeadJournal, owner: string) {
  const buckets = new Map<string, Interval[]>();
  const db = journal.database();
  let size = 0;
  const put = (row: ReturnType<typeof db.all>[number]) => {
    const span = { member: String(row.member), started: Number(row.started), ended: Number(row.ended) };
    const list = buckets.get(span.member) ?? [];
    list.push(span);
    size++;
    buckets.set(span.member, list);
  };
  for (const row of journal.database().all('SELECT member,started,ended FROM lead_intervals WHERE owner=? ORDER BY started', [owner])) put(row);
  const refresh = (member: string) => {
    const list = buckets.get(member);
    const last = list?.at(-1);
    const rows = journal.database().all(`SELECT member,started,ended FROM lead_intervals
      WHERE owner=? AND member=? AND started>=? ORDER BY started`, [owner, member, last?.started ?? 0]);
    if (last) { list?.pop(); size--; }
    for (const row of rows) put(row);
  };
  const snapshot = (live: ReadonlyMap<string, number>, now: number) => {
    const timed = {
      has: (key: string) => Boolean(buckets.get(key)?.length || buckets.get(`job:${key}`)?.length
        || live.has(key) || live.has(`job:${key}`)),
    };
    const intervalsOf = (key: string) => {
      const result: Interval[] = [];
      for (const member of [key, `job:${key}`]) {
        for (const interval of buckets.get(member) ?? []) result.push(interval);
        const started = live.get(member);
        if (started !== undefined) result.push({ member, started, ended: now, running: true });
      }
      return result;
    };
    return { timed, intervalsOf };
  };
  return { snapshot, refresh, size: () => size };
}

export function directionDependencies() {
  const byMember = new Map<string, Set<string>>();
  const track = (id: string, members: Iterable<string>) => {
    for (const key of members) {
      const ids = byMember.get(key) ?? new Set<string>();
      ids.add(id);
      byMember.set(key, ids);
    }
  };
  const invalidate = (dirty: Set<string>, member: string) => {
    for (const id of byMember.get(sessionKey(member)) ?? []) dirty.add(id);
  };
  return { track, invalidate };
}
