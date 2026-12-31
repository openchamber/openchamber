import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/dispatch-results/bound-wait.js';
export type { WorkKind, WorkItem, RunningWorkItem, BoundItem, WatchedItem, ShellState, Notice, EndedEvidence } from '../../../contracts/lib/dispatch-results/bound-wait.js';

export const WORK_KINDS = ['shell', 'job', 'subagent', 'session', 'wait', 'workflow'] as const;
const optional = z.string().optional();
export const boundItemSchema = z.object({
  kind: z.enum(WORK_KINDS), id: z.string().min(1), label: z.string(), file: optional, directory: optional,
  lastOutputAt: z.number().finite().nonnegative().optional(),
});
export const watchedItemSchema = boundItemSchema.extend({ ended: z.literal(true).optional() });
export const publicWaitItems: typeof API.publicWaitItems = rows => rows.map(({ file: _file, directory: _dir, ...row }) =>
  ({ ...row, label: row.label.slice(0, 120) }));
export const describeItem: typeof API.describeItem = item => {
  const label = item.label.replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${item.kind} ${item.id}${label ? ` (${label})` : ''}`;
};
export const NOTHING_TO_BIND = 'Nothing you started is running now, so nothing would wake this session. Start what you wait for so that it wakes you: a background shell command, a subagent, a session you send with returnResult or create with ownWork, a wait (wait.start) or a workflow run. Then report waiting again; waitingOn takes its id. If nothing is left to wait for, report done, needs-decision or failed.';
function explain(missing: string[], running: readonly API.RunningWorkItem[]) {
  const hint = running.length
    ? `What you run now: ${running.map(describeItem).join('; ')}. Pass those ids in waitingOn, or leave waitingOn out to wait on all of them.`
    : NOTHING_TO_BIND;
  return `waitingOn names what is not running now: ${missing.join(', ')}. ${hint}`;
}
const bind = binding<(...args: [...Parameters<typeof API.bindWait>, typeof explain]) => ReturnType<typeof API.bindWait>>('dispatch.bound');
export const bindWait: typeof API.bindWait = (requested, running) => bind(requested, running, explain);
export const isLive = binding<typeof API.isLive>('dispatch.live');
type Job = API.EndedEvidence['jobs'][number];
const evidence = binding<(...args: Parameters<typeof API.endedLine>) => {
  lost?: Job; job?: Job; notice?: API.Notice; shell?: API.ShellState;
}>('dispatch.evidence');
export const endedLine: typeof API.endedLine = (item, sources) => {
  const name = describeItem(item);
  const { lost, notice, job, shell } = evidence(item, sources);
  if (lost) return `${name} stopped: its ${lost.kind === 'shell' ? 'background command' : lost.kind} ${lost.childSessionID ?? lost.id} is gone, as after an OpenCode restart, and will not wake it. Send the subagent a message if you still need its work.`;
  if (notice) {
    const ended = `${name} ended${notice.state ? ` (${notice.state})` : ''}`;
    return notice.where === 'inbox' ? `${ended}; OpenCode's notice with its result arrives with this message.`
      : `${ended}; its result is in your history.`;
  }
  const file = item.file ? ` Its output file: ${item.file}` : '';
  if (job) return `${name} ended (${job.status}), but OpenCode has not delivered its result to you.${file}`;
  if (shell && shell !== 'gone') return `${name} ended (${shell.status}${shell.exit === undefined ? '' : `, exit code ${shell.exit}`}), but OpenCode has not delivered its result to you.${file}`;
  switch (item.kind) {
    case 'job':
    case 'shell': return `${name} is gone: OpenCode no longer knows it and recorded no result.${item.kind === 'shell' && item.file ? ` Its output file, if it survived: ${item.file}` : ''}`;
    case 'subagent': return `${name} stopped without reporting: it is idle and nothing of it runs. Read its last reply with session.messages for ${item.id}, and start it again if you still need it.`;
    case 'session': return `${name} no longer runs; read its answer with session.messages for ${item.id}.`;
    case 'workflow': return `${name} no longer runs; read its result with workflow.result for ${item.id}.`;
    default: return `${name} ended without waking you.`;
  }
};
export const endedText: typeof API.endedText = (waiting, lines, running) => [
  `You reported waiting for: ${waiting}. Since then:`, ...lines.map(line => `- ${line}`),
  ...(running.length ? [`Still running: ${running.map(describeItem).join('; ')}.`] : []),
  'Take what you need from it and report where things stand.',
].join('\n');
const metadata = z.object({ source: optional, jobID: optional, shellID: optional, childID: optional, sessionID: optional, state: optional });
const type = z.literal('synthetic');
const history = z.object({ type, metadata });
const inbox = z.object({ type, payload: z.object({ metadata }) });
export const historyNotices: typeof API.historyNotices = records => records.flatMap(raw => {
  const row = history.safeParse(raw).data;
  return row ? [{ where: 'history' as const, ...row.metadata }] : [];
});
export const inboxNotices: typeof API.inboxNotices = records => records.flatMap(raw => {
  const row = inbox.safeParse(raw).data;
  return row ? [{ where: 'inbox' as const, ...row.payload.metadata }] : [];
});
