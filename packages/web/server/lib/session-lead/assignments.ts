import { z } from 'zod';
import { assignmentSchema } from '../dispatch-results/assignment.js';
import type { LeadJournal } from './journal.js';

type Measurement = z.infer<typeof assignmentSchema>;
type Usage = Pick<Measurement, 'tokens' | 'cost' | 'cacheReadTokens'>;
type Span = { started: number; ended: number };
type Worker = Usage & { sessionId: string; parent: string; born?: number | null | undefined; idle?: number | undefined };
type Interval = Span & { member: string };
const dispatch = z.object({ id: z.string(), member: z.string(), direction: z.string().nullable(), sent: z.number(), superseded: z.number().nullable() });
const memberOf = (id: string, machine: string | null) => machine ? `${machine}:${id}` : id;

export function assignmentHistory(journal: LeadJournal, owner: string, workers: Map<string, Worker>,
  intervals: Interval[], live: ReadonlyMap<string, number>, now: number, continuing?: ReadonlyMap<string, string>) {
  const db = journal.database();
  const sent = db.all('SELECT id,member,direction,sent,superseded FROM lead_assignments WHERE owner=? ORDER BY sent DESC,rowid DESC', [owner])
    .map((row) => dispatch.parse(row));
  const latest = new Map<string, string>();
  const measured = new Map<string, (Measurement & { waiting: boolean })[]>();
  const children = new Map<string, string[]>();
  for (const [key, worker] of workers) {
    const list = children.get(worker.parent) ?? [];
    list.push(key);
    children.set(worker.parent, list);
  }
  for (const item of sent) if (!latest.has(item.member)) latest.set(item.member, item.id);
  if (sent.length) for (const row of db.all(`SELECT json_extract(body,'$.assignment') AS measurement,json_extract(body,'$.state') AS state,
    json_extract(body,'$.sessionId') AS session,json_extract(body,'$.machineId') AS machine FROM lead_facts
    WHERE owner=? AND json_extract(body,'$.assignment') IS NOT NULL ORDER BY json_extract(body,'$.assignment.ended') DESC,sequence DESC`, [owner])) {
    const value = assignmentSchema.parse(JSON.parse(String(row.measurement)));
    const key = `${memberOf(String(row.session), row.machine ? String(row.machine) : null)}/${value.id}`;
    const list = measured.get(key) ?? [];
    list.push({ ...value, waiting: row.state === 'waiting' });
    measured.set(key, list);
  }
  return (item: { id: string; assignmentIds?: string[] | undefined; closedAt: number | null }, pools: Set<string>) => {
    const ids = new Set(item.assignmentIds);
    const windows = new Map<string, Span[]>();
    const usage = new Map<string, Usage[]>();
    const active = new Set<string>();
    const unsettled = new Set<string>();
    const waits = new Map<string, { since: number; children: string[] }>();
    const reports: string[] = [];
    const until = item.closedAt ?? now;
    const add = (key: string, span: Span, value: Usage) => {
      if (pools.has(key)) return;
      const list = windows.get(key) ?? [];
      list.push(span);
      windows.set(key, list);
      const values = usage.get(key) ?? [];
      values.push(value);
      usage.set(key, values);
    };
    for (const job of sent) {
      if (job.direction !== item.id && !ids.has(job.id)) continue;
      const key = job.member;
      const records = measured.get(`${key}/${job.id}`);
      const value = records?.find((m) => m.ended <= until) ?? records?.at(-1);
      if (item.closedAt === null && job.superseded === null && latest.get(key) === job.id && (!value || value.waiting)) {
        unsettled.add(key);
        const since = value?.started ?? job.sent;
        const branch = new Set([key]);
        for (const parent of branch) for (const child of children.get(parent) ?? []) {
          const born = workers.get(child)?.born;
          if (born && born >= since && born <= (value?.ended ?? now) && !latest.has(child)) branch.add(child);
        }
        branch.delete(key);
        waits.set(key, { since, children: [...branch] });
      }
      reports.push(`${key}/${job.id}`);
      const since = live.get(key);
      const current = job.superseded === null || continuing?.get(key) === job.id;
      const running = current && item.closedAt === null && latest.get(key) === job.id && since !== undefined && since >= job.sent
        && (value ? value.waiting : (workers.get(key)?.idle ?? 0) < job.sent
          && !intervals.some((i) => i.member === key && i.started >= job.sent && i.ended < since));
      if (running) active.add(key);
      const span = { started: value?.started ?? job.sent, ended: Math.min(running ? now : value?.ended ?? job.sent, until) };
      add(key, span, value && value.ended <= until ? value : {});
      if (span.ended <= span.started) continue;
      const branch = new Map([[key, running]]);
      for (const [parent, ownsBranch] of branch) for (const child of children.get(parent) ?? []) {
        const entry = workers.get(child);
        if (!entry?.born || entry.born < span.started || entry.born >= span.ended || branch.has(child)) continue;
        const inherited = ownsBranch && !latest.has(child);
        branch.set(child, inherited);
        if (inherited && live.has(child)) active.add(child);
        const contained = entry.idle && entry.idle <= span.ended && !live.has(child);
        add(child, { ...span, started: entry.born }, contained ? entry : {});
      }
    }
    const scoped = new Map<string, Usage>();
    const missing = new Map<string, Set<keyof Usage>>();
    for (const [key, values] of usage) {
      const gaps = new Set<keyof Usage>();
      const sum = (field: keyof Usage) => {
        const amounts = values.flatMap((v) => v[field] ?? []);
        if (amounts.length < values.length || active.has(key)) gaps.add(field);
        return amounts.length ? amounts.reduce((a, b) => a + b, 0) : undefined;
      };
      scoped.set(key, { tokens: sum('tokens'), cost: sum('cost'), cacheReadTokens: sum('cacheReadTokens') });
      missing.set(key, gaps);
    }
    const times = intervals.flatMap((interval) => {
      const key = interval.member.replace(/^job:/, '');
      if (pools.has(key) || key.startsWith('pool:')) return [interval];
      return (windows.get(key) ?? []).map((span) => ({
        member: interval.member, started: Math.max(span.started, interval.started), ended: Math.min(span.ended, interval.ended),
      })).filter((span) => span.ended > span.started);
    }).sort((a, b) => a.started - b.started);
    return { scoped, times, active, reports, missing, unsettled, waits };
  };
}
