import type { SavedWorkflow } from './api';
import { openWorkflowQuestions, type WorkflowRun } from './model';

export type WorkflowRunGroup = { name: string; runs: WorkflowRun[] };

export type WorkflowNavigation = {
  needsYou: WorkflowRun[];
  running: WorkflowRun[];
  saved: SavedWorkflow[];
  history: WorkflowRunGroup[];
};

export const workflowOfRun = (run: Pick<WorkflowRun, 'savedName' | 'name'>): string => run.savedName ?? run.name;

const needsUser = (run: WorkflowRun): boolean => run.state === 'awaiting-approval' || openWorkflowQuestions(run).length > 0;

const runText = (run: WorkflowRun, sessionTitle: string | undefined): string => [
  run.name,
  run.savedName,
  run.description,
  sessionTitle,
  run.trigger?.kind,
  run.error,
  run.resultPreview,
  ...run.agents.map((agent) => agent.label),
  ...run.steps.map((step) => step.name),
  ...run.questions.flatMap((question) => [question.question, question.answer?.choice, question.answer?.note]),
  ...run.logs.map((line) => line.message),
].filter(Boolean).join('\n').toLowerCase();

const queryTerms = (query: string): string[] => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

const matchesAll = (text: string, terms: readonly string[]): boolean => terms.every((term) => text.includes(term));

export const buildWorkflowNavigation = (
  runs: readonly WorkflowRun[],
  saved: readonly SavedWorkflow[],
  query: string,
  sessionTitle: (sessionId: string) => string | undefined,
): WorkflowNavigation => {
  const terms = queryTerms(query);
  const matches = (run: WorkflowRun) => terms.length === 0 || matchesAll(runText(run, run.parentSessionId ? sessionTitle(run.parentSessionId) : undefined), terms);
  const newestFirst = runs.filter(matches).sort((left, right) => right.createdAt - left.createdAt);
  const groups = new Map<string, WorkflowRun[]>();
  const navigation: WorkflowNavigation = { needsYou: [], running: [], saved: [], history: [] };
  for (const run of newestFirst) {
    if (needsUser(run)) navigation.needsYou.push(run);
    else if (run.state === 'running' || run.state === 'waiting') navigation.running.push(run);
    else {
      const name = workflowOfRun(run);
      const group = groups.get(name);
      if (group) group.push(run);
      else groups.set(name, [run]);
    }
  }
  navigation.history = [...groups.entries()].map(([name, groupRuns]) => ({ name, runs: groupRuns }));
  navigation.saved = saved.filter((workflow) => terms.length === 0
    || matchesAll([workflow.name, workflow.description].filter(Boolean).join('\n').toLowerCase(), terms));
  return navigation;
};

export const HISTORY_GROUP_PREVIEW = 5;
