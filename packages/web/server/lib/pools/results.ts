import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { Item, Pool } from './contracts.js';
import { shownId } from './names.js';
import { dependenciesFor } from './queue.js';
import type { poolStatus } from './status.js';

const readMore = 'Read full reports and evidence with squad.result and squad:{key,attempt?}. For pages use squad:{after:0,limit:5} and continue with the returned after while hasMore.';
export const resultInput = z.strictObject({
  all: z.literal(true).optional(),
  key: z.string().min(1).max(96).optional(), attempt: z.number().int().positive().optional(),
  after: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(200).optional(),
}).refine(q => !q.attempt || (q.key && q.after === undefined && q.limit === undefined), 'Use attempt with a task key and no pagination');

function evidenceFor(item: Item, attempt?: number) {
  const history = attempt === undefined ? undefined : item.history?.find(row => row.attempt === attempt);
  if (attempt && !history && (attempt !== item.attempts || item.attempt)) throw new OpenChamberControlError('No report for this attempt', 404);
  const report = history ? history.report : item;
  return { key: item.key, attempt: attempt ?? item.attempts, outcome: history ? history.outcome : item.outcome,
    summary: report?.summary, evidence: report?.evidence, findings: report?.findings, artifacts: report?.artifacts,
    closedByOwner: history ? undefined : item.closed };
}

export function taskInputs(pool: Pool, item: Item) {
  const keys = dependenciesFor(pool, item);
  if (item.replyTo) keys.unshift(item.replyTo);
  const results = [];
  let remaining = 32000 - JSON.stringify(keys).length - readMore.length - 100;
  let truncated = false;
  for (const task of pool.tasks) {
    if (!keys.includes(task.key)) continue;
    const entry = evidenceFor(task, task.key === item.replyTo ? item.replyAttempt : undefined);
    const size = JSON.stringify(entry).length + 1;
    if (size > remaining) {
      truncated = true;
      const preview = { key: entry.key, attempt: entry.attempt, outcome: entry.outcome, summary: entry.summary?.slice(0, 240), truncated: true };
      const previewSize = JSON.stringify(preview).length + 1;
      if (previewSize <= remaining) {
        results.push(preview);
        remaining -= previewSize;
      }
      continue;
    }
    results.push(entry);
    remaining -= size;
  }
  return `Inputs: ${JSON.stringify({ keys, results, truncated, read: truncated ? readMore : undefined })}`;
}

export function resultLabel(task: Item) {
  if (task.state === 'done' && task.history?.at(-1)?.report?.state !== 'failed') {
    if (task.outcome === 'fail') return 'completed, negative verdict';
    if (task.outcome === 'partial') return 'completed, partial result';
  }
  return `${task.outcome ?? task.state}${task.closed ? ', closed by the owner' : task.accepted === false ? ', unaccepted' : ''}`;
}

export function completionNote(pool: Pool) {
  const heading = `Squad ${shownId(pool.poolId)} ${pool.state}. ${readMore}`;
  const keys = `Task keys: ${pool.tasks.map(t => t.key).join(', ')}`;
  const lines = [heading, keys];
  let remaining = 12000 - heading.length - keys.length - 120;
  let omitted = 0;
  for (const t of pool.tasks) {
    const context = t.history?.at(-1)?.context;
    const line = `${t.key} (${resultLabel(t)}): ${t.summary ?? t.state}${context ? `\n${context}` : ''}`;
    if (line.length + 1 > remaining) omitted++;
    else {
      lines.push(line);
      remaining -= line.length + 1;
    }
  }
  if (omitted) lines.push(`${omitted} summaries omitted. Use squad.result for the complete records.`);
  return lines.join('\n');
}

function page<T>(rows: T[], after = 0, limit = 200) {
  const entries: T[] = [];
  let remaining = 256000;
  for (const row of rows.slice(after, after + limit)) {
    remaining -= JSON.stringify(row).length;
    if (remaining < 0 && entries.length) break;
    entries.push(row);
  }
  const cursor = after + entries.length;
  return { entries, after: cursor, hasMore: cursor < rows.length };
}

type TaskStatus = ReturnType<typeof poolStatus>['tasks'][number];
function fullTask(item: Item, status: TaskStatus) {
  const { attempt, machine: _machine, resources: _resources, ...task } = item;
  return { ...task, ...status, brief: item.brief, acceptance: item.acceptance, summary: item.summary,
    question: item.question, progress: attempt?.updates?.at(-1), truncated: false };
}

export function taskResults(pool: Pool, statuses: TaskStatus[], query: z.infer<typeof resultInput>) {
  const { key, attempt, after, limit } = query;
  const keys = pool.tasks.map(t => t.key);
  if (!key) {
    const rows = pool.tasks.map((task, i) => {
      const status = statuses[i];
      if (!status) throw new Error('Missing squad task status');
      return fullTask(task, status);
    });
    const { entries, ...cursor } = page(rows, after, limit);
    return { keys, tasks: entries, ...cursor, truncated: cursor.hasMore, read: cursor.hasMore ? readMore : undefined };
  }
  const index = keys.indexOf(key);
  const item = pool.tasks[index];
  const status = statuses[index];
  if (!item || !status) throw new OpenChamberControlError('Task not found in this squad', 404);
  const task = fullTask(item, status);
  if (attempt) {
    const record = evidenceFor(item, attempt);
    const row = item.history?.find(entry => entry.attempt === attempt);
    const selected = row ? {
      title: task.title, role: task.role, brief: task.brief, authority: task.authority, acceptance: task.acceptance,
      attempts: item.attempts, worker: row.worker, model: row.model, machine: row.machine, sessionId: row.sessionId,
      startedAt: row.startedAt, finishedAt: row.finishedAt, spent: row.spent, context: row.context, history: [row], ...record,
      waitingFor: undefined,
    } : { ...task, ...record };
    return { tasks: [selected], after: 1, hasMore: false };
  }
  const { entries, ...cursor } = page(item.history ?? [], after, limit);
  return { tasks: [{ ...task, history: entries }], ...cursor, truncated: cursor.hasMore,
    read: cursor.hasMore ? 'Continue squad.result with the same key and the returned after for more attempts.' : undefined };
}
