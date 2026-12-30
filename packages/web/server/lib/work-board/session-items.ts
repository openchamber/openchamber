import type { createTeamStatus } from '../session-lead/team-status.js';
import { minutesBetween, oneLine, waitingFor, type BoardItem, type Cause, type Placed } from './contracts.js';

export type Team = Awaited<ReturnType<ReturnType<typeof createTeamStatus>>>;
type Member = Team['members'][number];

const SETTLING_MS = 2 * 60_000;

const waitText = ({ state, wait, stateSince, subtree }: Member) => {
  if (!wait && state !== 'waiting') return null;
  const what = wait?.for || wait?.running.join(', ') || (subtree.active ? 'child sessions' : 'background work');
  const since = wait?.since ?? (state === 'waiting' ? stateSince : null);
  return waitingFor(what, since, wait?.lastOutputAt);
};

const waitCause = ({ wait }: Member): Cause | undefined => wait && {
  code: 'waits', name: oneLine(wait.for ?? wait.running.join(', '), 160) || undefined, at: wait.since ?? undefined, of: wait.firstEstimate ?? undefined,
};

const idle = (member: Member, now: number): Placed => {
  const { stateSince, assignedAt, lastReport, tokens } = member;
  const current = lastReport && lastReport.at >= (assignedAt ?? 0) ? lastReport : null;
  if (current) {
    if (current.state !== 'waiting') return { state: 'stopped', since: current.at, why: 'ended its turn without a result', cause: { code: 'noResult' } };
    const why = 'its wait ended and nothing it started runs';
    return { state: 'stopped', since: current.at, why: `${why}: ${current.summary}`, cause: { code: 'noResult' }, said: current.summary };
  }
  const since = Math.max(stateSince ?? 0, assignedAt ?? 0) || null;
  if (!assignedAt && !tokens) return { state: 'planned', since, why: 'created without a prompt', cause: { code: 'notStarted' } };
  if (since !== null && now - since < SETTLING_MS) return { state: 'working', since, why: 'between turns' };
  return { state: 'stopped', since, cause: { code: 'idle' }, why: assignedAt && lastReport ? `no result since your last message, ${minutesBetween(assignedAt, now)} min ago` : 'idle and never reported a result' };
};

const place = (member: Member, now: number): Placed => {
  if (member.providerStall) return { state: 'stopped', stuck: true, since: member.providerStall.since,
    why: 'stalled-on-provider', cause: { code: 'silent', at: member.providerStall.since } };
  const { state, stateSince: since, lastReport } = member;
  const report = lastReport ? lastReport.summary : null;
  switch (state) {
    case 'blocked': return { state: 'needs decision', since, why: 'waits for an answer or an approval in its session', cause: { code: 'asksInSession' } };
    case 'needs-decision': return { state: 'needs decision', since, why: report, cause: { code: 'needsLead' }, said: report };
    case 'working': case 'waiting': return { state: 'working', since, why: waitText(member), cause: waitCause(member) };
    case 'done': return { state: 'submitted', since, why: report, cause: { code: 'toJudge' }, said: report };
    case 'failed': return lastReport?.state === 'error'
      ? { state: 'stopped', since, why: 'failed without a report', cause: { code: 'failed' } }
      : { state: 'stopped', since, why: `failed: ${report ?? 'no reason given'}`, cause: { code: 'failed' }, said: report };
    case 'unknown': return { state: 'working', since: lastReport?.at ?? null, why: 'state not confirmed yet, its machine has not answered', cause: { code: 'machineSilent' } };
    case 'idle': return idle(member, now);
  }
};

export const sessionItems = (team: Team): BoardItem[] => team.members.map((member) => {
  const title = oneLine(member.title ?? member.sessionId, 100);
  const { stuck = false, ...placed } = place(member, team.at);
  const { subtree, lastReport } = member;
  const sum = (own: number | null, below: number | null) => (own === null && below === null ? null : (own ?? 0) + (below ?? 0));
  return {
    id: member.sessionId, kind: 'session', title, outcome: title, ...placed, stuck,
    machineId: member.machineId,
    worker: member.model, model: member.model, machine: member.machine, attempts: member.assignments,
    tokens: sum(member.tokens, subtree.tokens), cost: sum(member.cost, subtree.cost),
    resultAt: Math.max(lastReport?.at ?? 0, member.assignedAt ?? 0) || null, sessionId: member.sessionId,
  };
});
