import type { Item, Pool } from '../pools/contracts.js';
import { REPORT_STATES } from '../dispatch-results/report.js';
import { shownId } from '../pools/names.js';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { evidenceSchema } from '../session-lead/overview.js';
import { oneLine, type BoardItem } from './contracts.js';
import { age, type ItemDetails } from './render.js';
import type { Run } from './run-items.js';
import type { Team } from './session-items.js';

const REPORT_SHOWN = 8000;
const EVIDENCE_SHOWN = 6000;
const LIST_SHOWN = 20;
const REPORTS_SHOWN = 3;

const cut = (text: string, limit: number, rest: string) => (text.length > limit ? `${text.slice(0, limit)}\n[Cut at ${limit} characters. ${rest}]` : text);
const latest = (lines: string[]) => (lines.length > LIST_SHOWN ? [`${lines.length - LIST_SHOWN} earlier left out`, ...lines.slice(-LIST_SHOWN)] : lines).join('\n');

const taskNext = (pool: Pool, task: Item, { state }: BoardItem) => {
  const squad = `squadId ${shownId(pool.poolId)}`;
  const closing = `Close it as it is with squad.resolve, ${squad} and squad:{key:"${task.key}",decision:"close",reason}. If other work waits for it, the refusal names that work.`;
  if (state === 'submitted' && task.outcome === 'pass') return `Next: squad.accept with ${squad} and squad:{key:"${task.key}",reason}, ${task.escalated ? `or squad.resolve with squad:{key:"${task.key}",attempt:${task.attempts},decision:"retry",reason} to return it.` : 'or squad.rework with the same fields to return it.'}`;
  if (state === 'submitted') return `Next: squad.rework with ${squad} and squad:{key:"${task.key}",reason}, or lead.board with judged:["${shownId(pool.poolId)}/${task.key}"] when nothing more is owed.`;
  if (task.escalated) return `Next: squad.resolve with ${squad} and squad:{key:"${task.key}",attempt:${task.attempts},decision:"retry" or "cancel",reason}. ${closing}`;
  if (task.state === 'blocked') {
    const help = task.continueAfterQuestion && task.history?.at(-1)?.requestedHelp;
    return `Next: squad.answer with ${squad} and squad:{key:"${task.key}",${help ? `attempt:${task.attempts},decision:"approve" or "decline",reason` : 'answer'}}. ${closing}`;
  }
  return state === 'needs decision' ? `Next: squad.rework with ${squad} and squad:{key:"${task.key}",reason}, or ${closing[0]?.toLowerCase()}${closing.slice(1)}` : null;
};

export const taskDetails = (pool: Pool, task: Item, item: BoardItem): ItemDetails => {
  const more = `Read the rest with squad.result, squadId ${shownId(pool.poolId)} and squad:{key:"${task.key}"}.`;
  const report = task.attempt?.report ?? task;
  const update = task.attempt?.updates?.at(-1);
  const attempt = task.history?.at(-1);
  const list = (title: string, lines: string[] = []) => (lines.length ? [cut(`${title}:\n${lines.map((line) => `- ${line}`).join('\n')}`, EVIDENCE_SHOWN, more)] : []);
  const attempts = (task.history ?? []).map((row) => [
    `- attempt ${row.attempt}${row.phase ? `, phase ${row.phase}` : ''}: ${row.outcome ?? 'no verdict'}`,
    row.startedAt && row.finishedAt ? age(row.startedAt, row.finishedAt) : null, row.worker ?? row.sessionId, row.machine && `on ${row.machine}`,
    row.reason && `reason: ${oneLine(row.reason, 200)}`,
  ].filter(Boolean).join(', '));
  return {
    ...(task.state === 'blocked' && !attempt?.report && { lastReply: attempt?.lastReply ?? null }),
    attempts: [
      ...(update?.state === 'waiting' && update.waitingOn?.length ? [`Waiting on: ${update.waitingOn.join(', ')}`] : []),
      ...(attempts.length ? [`Attempts so far:\n${latest(attempts)}`] : []),
    ],
    reports: [
      ...(report.summary ? [`Last report:\n${cut(report.summary, REPORT_SHOWN, more)}`] : []),
      ...list('Evidence', report.evidence), ...list('Findings', report.findings?.map(({ id, title, detail }) => `${id}: ${title}. ${detail}`)),
      ...(report.artifacts?.length ? [`Files attached: ${report.artifacts.length}. ${more}`] : []),
      ...(task.question ? [`Asked of you:\n${task.question}`] : []),
    ],
    next: taskNext(pool, task, item),
  };
};

export const sessionDetails = (database: () => SqliteConnection, owner: string, team: Team, item: BoardItem): ItemDetails => {
  const member = team.members.find(({ sessionId, machine }) => sessionId === item.id && machine === item.machine);
  const rows = database().all(`SELECT body FROM lead_facts WHERE owner=? AND json_extract(body,'$.source')='session'
    AND json_extract(body,'$.sessionId')=? AND json_extract(body,'$.machineId') IS ? ORDER BY sequence DESC LIMIT ?`, [owner, item.id, member?.machineId ?? item.machine, REPORTS_SHOWN])
    .map(({ body }) => evidenceSchema.parse(JSON.parse(String(body))));
  const sent = database().all('SELECT sent FROM lead_assignments WHERE owner=? AND (member=? OR member LIKE ?) ORDER BY sent', [owner, item.id, `%:${item.id}`])
    .map((row) => `- ${age(Number(row.sent), team.at)} ago`);
  const more = `Read the rest with session.messages and sessionId ${item.id}.`;
  const known = member?.lastReport;
  const commands = (member?.wait?.on ?? []).map(({ id, label, ended, lastOutputAt }) =>
    `- ${id}: ${oneLine(label, 160)}${ended ? ' (ended)' : ''}${lastOutputAt == null ? '' : `, last output ${new Date(lastOutputAt).toISOString()}`}`);
  const [latestRow] = rows;
  const current = member?.assignmentId && latestRow?.assignment?.id === member.assignmentId ? latestRow : null;
  const reported = (state: string) => REPORT_STATES.some(value => value === state);
  const missing = item.state === 'stopped' && !(known && known.at >= (member?.assignedAt ?? 0) && reported(known.state));
  const shown = rows.length ? rows.filter(row => reported(row.state)) : known && reported(known.state) ? [{ state: known.state, at: known.at, text: known.summary }] : [];
  const next = {
    submitted: `Next: new work with session.send, or lead.board with judged:["${item.id}"], or session.archive when you need it no more.`,
    'needs decision': 'Next: answer it with session.send and returnResult:true. What waits in the session itself is answered there.',
    stopped: `Next: session.send with what is still owed, or lead.board with judged:["${item.id}"] when nothing is.`,
  };
  return {
    ...(missing && { lastReply: current?.lastReply ?? null }),
    attempts: [
      ...(commands.length ? [`Waiting on:\n${commands.join('\n')}`] : []),
      ...(sent.length ? [`Messages with work from you:\n${latest(sent)}`] : []),
    ],
    reports: shown.map(({ state, at, text }, index) => `${index || missing ? 'Earlier report' : 'Last report'}, ${state}, ${age(at, team.at)} ago:\n${cut(text, index || missing ? 1500 : REPORT_SHOWN, more)}`),
    next: item.state === 'submitted' || item.state === 'needs decision' || item.state === 'stopped' ? next[item.state] : null,
  };
};

export const runDetails = (run: Run): ItemDetails => ({
  attempts: run.agents.length ? [`Agents:\n${latest(run.agents.map(({ key, label, state, error }) => `- ${key}${label && label !== key ? ` "${oneLine(label, 80)}"` : ''}: ${state}${error ? `, ${oneLine(error, 200)}` : ''}`))}`] : [],
  reports: [
    ...(run.resultPreview === undefined ? [] : [`Start of the result:\n${run.resultPreview}`]),
    ...run.questions.filter(({ answeredAt }) => answeredAt === undefined).map(({ question }) => `Asks the user:\n${question}`),
  ],
  next: `The whole result: workflow.result with runId ${run.id}, and agent set to a key for one agent's answer.`,
});
