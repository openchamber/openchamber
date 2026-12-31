import { escapeAttribute } from '../../dispatch-results/runtime.js';
import { isWorkflowText } from '../contracts.js';
import type { WorkflowText } from '../contracts.js';
import type { WorkflowAgent, WorkflowRun } from '../store.js';

const RESULT_CHAR_LIMIT = 50_000;
const PREVIEW_CHAR_LIMIT = 400;
const FAILURES_SHOWN = 10;
const AGENTS_PER_FAILURE = 10;
const FAILURE_CHAR_LIMIT = 500;

export const truncate = <T extends WorkflowText>(text: T, limit: number) => (text.length > limit ? `${text.slice(0, limit)}…` : text);
const asText = (value: WorkflowAgent['result']) => (isWorkflowText(value) ? value : JSON.stringify(value ?? null, null, 2));

const preview = (value: WorkflowRun['result']): WorkflowRun['result'] => JSON.parse(JSON.stringify(asText(value).slice(0, PREVIEW_CHAR_LIMIT + 1)));

export const lightenWorkflowRun = (run: WorkflowRun): WorkflowRun => ({
  ...run,
  script: '',
  args: undefined,
  agents: run.agents.map((agent) => ({
    ...agent,
    prompt: '',
    schema: undefined,
    submitted: undefined,
    delivered: undefined,
    result: agent.state === 'completed' ? preview(agent.result) : undefined,
  })),
  steps: run.steps.map((step) => ({ ...step, result: step.state === 'completed' ? preview(step.result) : undefined })),
  logs: run.logs.slice(-20),
  result: run.result === undefined ? undefined : preview(run.result),
});

export const isResumable = (run: WorkflowRun) => run.version !== 1 && (
  run.state === 'failed' || run.state === 'stopped'
  || (run.state === 'completed' && !run.round && run.agents.some((agent) => agent.state === 'failed'))
);

export const summarizeRun = (run: WorkflowRun) => ({
  id: run.id,
  version: run.version,
  origin: run.origin,
  trigger: run.trigger,
  savedName: run.savedName,
  parentSessionId: run.parentSessionId,
  directory: run.directory,
  name: run.name,
  description: run.description,
  state: run.state,
  resumable: isResumable(run),
  attempt: run.attempt,
  createdAt: run.createdAt,
  startedAt: run.startedAt,
  endedAt: run.endedAt,
  currentPhase: run.currentPhase,
  phases: run.phases,
  plan: run.state === 'awaiting-approval' ? run.plan : undefined,
  agents: run.agents.map((agent) => ({
    key: agent.key,
    label: agent.label,
    phase: agent.phase,
    state: agent.state,
    sessionId: agent.sessionId,
    machine: agent.node ? { id: agent.node.nodeId, name: agent.node.name } : undefined,
    chosenByAuto: agent.chosenByAuto,
    directory: agent.node?.directory,
    replayed: agent.replayed,
    startedAt: agent.startedAt,
    endedAt: agent.endedAt,
    model: agent.modelUsed ?? agent.model,
    usage: agent.usage,
    error: agent.error,
    preview: agent.state === 'completed' ? truncate(asText(agent.result), PREVIEW_CHAR_LIMIT) : undefined,
  })),
  steps: run.steps.map((step) => ({
    key: step.key,
    name: step.name,
    phase: step.phase,
    state: step.state,
    replayed: step.replayed,
    startedAt: step.startedAt,
    endedAt: step.endedAt,
    error: step.error,
    preview: step.state === 'completed' ? truncate(asText(step.result), PREVIEW_CHAR_LIMIT) : undefined,
  })),
  questions: run.questions.map((question) => ({
    key: question.key,
    question: question.question,
    choices: question.choices,
    phase: question.phase,
    replayed: question.replayed,
    askedAt: question.askedAt,
    answeredAt: question.answeredAt,
    answer: question.answer,
  })),
  logs: run.logs.slice(-20),
  error: run.error,
  resultPreview: run.result === undefined ? undefined : truncate(asText(run.result), PREVIEW_CHAR_LIMIT),
});

const prSummary = (round: NonNullable<WorkflowRun['round']>) => {
  if (!round.outcomes) return [];
  const counts = new Map<string, number[]>();
  const unfinished = [];
  for (const [number, outcome] of round.outcomes) {
    const group = counts.get(outcome) ?? [];
    group.push(number);
    counts.set(outcome, group);
    if (!['merged', 'draft', 'skip'].includes(outcome)) unfinished.push(number);
  }
  const list = (numbers: number[]) => `${numbers.length}${numbers.length ? ` (${numbers.map(n => `#${n}`).join(', ')})` : ''}`;
  const labels = new Map([
    ['push', 'Missing push permission'], ['merge', 'Missing merge permission'], ['red', 'Red CI'], ['blocked', 'Blocked'],
    ['close', 'Proposed closure'], ['decline', 'Proposed decline'], ['unfinished', 'Incomplete work'],
  ]);
  return [
    `PRs: ${round.outcomes.length} total, ${counts.get('merged')?.length ?? 0} merged, ${counts.get('draft')?.length ?? 0} drafts, ${counts.get('skip')?.length ?? 0} skipped.`,
    `Unfinished PRs: ${list(unfinished)}.`,
    ...Array.from(counts, ([stage, numbers]) => ['merged', 'draft', 'skip'].includes(stage) ? [] : [`${labels.get(stage) ?? stage}: ${list(numbers)}.`]).flat(),
    '',
  ];
};

const oneLine = (text: string, limit: number) => truncate(text.replace(/\s+/g, ' ').trim(), limit);

const failureLines = (run: WorkflowRun) => {
  const byError = new Map<string, WorkflowAgent[]>();
  for (const agent of run.agents) {
    if (agent.state !== 'failed') continue;
    const error = agent.error ?? 'unknown error';
    byError.set(error, [...byError.get(error) ?? [], agent]);
  }
  if (byError.size === 0) return [];
  const groups = [...byError].slice(0, FAILURES_SHOWN).map(([error, agents]) => {
    const names = agents.slice(0, AGENTS_PER_FAILURE).map((agent) => `"${oneLine(agent.label, 80)}" (${agent.sessionId ?? 'no session'})`);
    const more = agents.length - names.length;
    return `- ${oneLine(error, FAILURE_CHAR_LIMIT)}: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
  });
  const hidden = byError.size - groups.length;
  return [
    '', 'Failed agents, by error:', ...groups,
    ...(hidden > 0 ? [`- ${hidden} more errors: read them with workflow.status for ${run.id}.`] : []),
  ];
};

export const reportText = (run: WorkflowRun) => {
  const attributes = `runId="${run.id}" name="${escapeAttribute(run.name)}" state="${run.state}"`;
  const counts = run.agents.reduce<Partial<Record<WorkflowAgent['state'], number>>>((total, agent) => ({ ...total, [agent.state]: (total[agent.state] ?? 0) + 1 }), {});
  const tally = Object.entries(counts).map(([state, count]) => `${count} ${state}`).join(', ') || 'no agents';
  const lines: (string | WorkflowText)[] = [...(run.round ? prSummary(run.round) : []), `Agents: ${tally}.`, ...failureLines(run)];
  if (run.state === 'completed') {
    const result = asText(run.result);
    lines.push('', result.length > RESULT_CHAR_LIMIT
      ? `${result.slice(0, RESULT_CHAR_LIMIT)}\n\n[Cut at ${RESULT_CHAR_LIMIT} characters; read the rest with workflow.result for ${run.id}.]`
      : result);
    if (isResumable(run)) {
      lines.push('', 'Once the cause of the failures is gone, workflow.resume runs the failed agents again, with any agent whose prompt changes as a result, and reuses the completed answers.');
    }
  } else if (run.state === 'failed') {
    lines.push('', `The workflow failed: ${run.error ?? 'unknown error'}`, '',
      'workflow.resume runs the same script and reuses completed agents and steps. If the script needs a fix, check the corrected script with workflow.check before proposing a new run.');
  } else if (run.state === 'stopped') {
    lines.push('', `${run.error ?? 'The user stopped the workflow.'} ${run.version === 1
      ? 'An earlier version of OpenChamber made this run, so it cannot be resumed: run the workflow again.'
      : 'workflow.resume continues it and reuses completed agents and steps.'}`);
  } else if (run.state === 'declined') {
    lines.push('', 'The user declined to run this workflow. Continue from what they say next.');
  }
  lines.push('', `Each agent's full answer: workflow.result with runId ${run.id} and agent set to its key or session id.`);
  return `<openchamber-workflow ${attributes}>\n${lines.join('\n')}\n</openchamber-workflow>`;
};
