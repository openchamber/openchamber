import type { summarizeRun } from '../workflows/engine/report.js';
import { oneLine, type BoardItem, type Cause, type Placed } from './contracts.js';

export type Run = ReturnType<typeof summarizeRun>;

const place = (run: Run): Placed => {
  const since = run.endedAt ?? run.startedAt ?? run.createdAt;
  const question = run.questions.find(({ answeredAt }) => answeredAt === undefined);
  const count = run.agents.filter(({ state }) => state === 'completed').length;
  const agents = `${count} of ${run.agents.length} started agents done`;
  const cause: Cause = { code: 'agents', count, of: run.agents.length };
  switch (run.state) {
    case 'awaiting-approval': return { state: 'needs decision', since: run.createdAt, why: 'waits for the user to approve it in the chat' };
    case 'running': case 'waiting':
      if (question) return { state: 'needs decision', since: question.askedAt, why: `asks the user: ${oneLine(question.question, 200)}` };
      return { state: 'working', since, cause, said: run.currentPhase ? oneLine(run.currentPhase, 60) : null, why: `${run.currentPhase ? `phase ${oneLine(run.currentPhase, 60)}, ` : ''}${agents}` };
    case 'completed': return { state: 'submitted', since, why: agents, cause: { code: 'toJudge' }, owed: run.agents.some(({ state }) => state === 'failed') ? 'work' : undefined };
    case 'failed': return { state: 'stopped', since, why: `failed: ${oneLine(run.error ?? 'no reason given', 200)}`, cause: { code: 'failed' }, said: run.error ? oneLine(run.error, 200) : null };
    case 'stopped': return { state: 'dropped', since, why: run.error ? oneLine(run.error, 200) : 'stopped', said: run.error ? oneLine(run.error, 200) : null };
    case 'declined': return { state: 'dropped', since, why: 'the user declined it', cause: { code: 'declined' } };
  }
};

export const runItem = (run: Run): BoardItem => {
  const { stuck = false, ...placed } = place(run);
  const usage = run.agents.flatMap((agent) => agent.usage ?? []);
  const machines = [...new Set(run.agents.flatMap(({ machine }) => machine?.name ?? []))];
  return {
    id: run.id, kind: 'run', title: oneLine(run.name, 100), outcome: oneLine(run.description || run.name, 240), ...placed, stuck,
    result: run.state === 'completed' && run.resultPreview ? { summary: String(run.resultPreview) } : undefined,
    worker: `workflow, ${run.agents.length} agents`, machine: machines.length ? machines.join(', ') : null, attempts: run.attempt,
    tokens: usage.length ? usage.reduce((sum, one) => sum + one.input + one.output + one.reasoning + one.cacheRead + one.cacheWrite, 0) : null,
    cost: usage.length ? usage.reduce((sum, one) => sum + one.cost, 0) : null,
    resultAt: run.endedAt ?? null, sessionId: null,
  };
};
