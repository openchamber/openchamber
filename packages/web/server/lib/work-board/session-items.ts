import type { createTeamStatus } from '../session-lead/team-status.js';
import { minutesBetween, oneLine, type BoardItem, type Cause, type Placed } from './contracts.js';

export type Team = Awaited<ReturnType<ReturnType<typeof createTeamStatus>>>;
type Member = Team['members'][number];

const SETTLING_MS = 2 * 60_000;

const waitText = ({ wait }: Member) => {
  if (!wait) return null;
  const what = wait.for ?? (wait.running.length ? wait.running.join(', ') : 'its own work');
  const age = wait.ageMinutes === null ? '' : `, ${wait.ageMinutes} min so far`;
  return `waits for ${oneLine(what, 160)}${age}, ${wait.firstEstimate === null ? 'no estimate given' : `first estimate ${wait.firstEstimate} min`}`;
};

const waitCause = ({ wait }: Member): Cause | undefined => wait && {
  code: 'waits', name: oneLine(wait.for ?? wait.running.join(', '), 160) || undefined, at: wait.since ?? undefined, of: wait.firstEstimate ?? undefined,
};

const idle = (member: Member, now: number): Placed => {
  const { stateSince, assignedAt, lastReport, tokens } = member;
  const current = lastReport && lastReport.at >= (assignedAt ?? 0) ? lastReport : null;
  if (current) {
    const why = current.state === 'waiting' ? 'its wait ended and nothing it started runs' : 'ended its turn without a result';
    return { state: 'stopped', since: current.at, why: `${why}: ${current.summary}`, cause: { code: 'noResult' }, said: current.summary };
  }
  const since = Math.max(stateSince ?? 0, assignedAt ?? 0) || null;
  if (!assignedAt && !tokens) return { state: 'planned', since, why: 'created without a prompt', cause: { code: 'notStarted' } };
  if (since !== null && now - since < SETTLING_MS) return { state: 'working', since, why: 'between turns' };
  return { state: 'stopped', since, cause: { code: 'idle' }, why: assignedAt && lastReport ? `no result since your last message, ${minutesBetween(assignedAt, now)} min ago` : 'idle and never reported a result' };
};

const place = (member: Member, now: number): Placed => {
  const { state, stateSince: since, lastReport } = member;
  const report = lastReport ? lastReport.summary : null;
  switch (state) {
    case 'blocked': return { state: 'needs decision', since, why: 'waits for an answer or an approval in its session', cause: { code: 'asksInSession' } };
    case 'needs-decision': return { state: 'needs decision', since, why: report, cause: { code: 'needsLead' }, said: report };
    case 'working': case 'waiting': return { state: 'working', since, stuck: member.hung, why: waitText(member), cause: waitCause(member) };
    case 'done': return { state: 'submitted', since, why: report, cause: { code: 'toJudge' }, said: report };
    case 'failed': return { state: 'stopped', since, why: `failed: ${report ?? 'no reason given'}`, cause: { code: 'failed' }, said: report };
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
    worker: member.model, model: member.model, machine: member.machine, attempts: member.assignments,
    tokens: sum(member.tokens, subtree.tokens), cost: sum(member.cost, subtree.cost),
    resultAt: Math.max(lastReport?.at ?? 0, member.assignedAt ?? 0) || null, sessionId: member.sessionId,
    lands: lastReport && lastReport.at >= (member.assignedAt ?? 0) ? lastReport.lands : undefined,
  };
});
