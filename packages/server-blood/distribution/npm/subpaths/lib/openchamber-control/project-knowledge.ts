import path from 'node:path';
import { binding } from '../../native.js';
import { parsePlanProgress } from '../project-context/plan-progress.js';
import { parsePlanMarkdown } from '../project-context/stored-inputs.js';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError } from './error.js';
import type { NoteInput, ProjectContext, TodoInput } from '../../../contracts/lib/project-context/contracts.js';
import type { ControlInput } from './contracts.js';
import type * as API from '../../../contracts/lib/openchamber-control/project-knowledge.js';
export type * from '../../../contracts/lib/openchamber-control/project-knowledge.js';

type Runtime = NonNullable<API.KnowledgeDependencies['projectContextRuntime']>;
type Failure = typeof OpenChamberControlError;
type Answer = Awaited<ReturnType<ReturnType<typeof API.createProjectKnowledgeActions>['execute']>>;
type Listed = Extract<Answer, { notes: unknown }>;
type PlanAnswer = Extract<Answer, { plan: unknown }>;
type Plan = Omit<API.PlanEntry, 'path'>;
interface Filter { planId?: string; ready?: boolean; kind?: 'note' | 'todo' | 'plan' }
type Step =
  | { step: 'createNote'; value: NoteInput }
  | { step: 'updateNote'; id: string; value: NoteInput; options: { expectedBody?: string } }
  | { step: 'createTodo'; value: TodoInput }
  | { step: 'updateTodo'; id: string; value: TodoInput }
  | { step: 'linkPlan'; id: string; value: { sessionId?: unknown } }
  | { step: 'createPlan'; value: { raw: string } }
  | { step: 'updatePlan'; id: string; value: { raw: string }; options: { expectedRaw?: string } };
const scope = binding<(error: Failure, input: ControlInput, context: ControlInput['directory']) => { projectId?: string; directory?: string }>('control.knowScope');
const filterOf = binding<(error: Failure, input: ControlInput) => Filter>('control.knowFilter');
const listed = binding<(project: string, context: ProjectContext, filter: Filter, personal: string, paths: typeof path) => Listed>('control.knowList');
const planned = binding<{ (project: string, plan: Plan, file: string): PlanAnswer;
  (project: string, plan: Plan, file: string, progress: ReturnType<typeof parsePlanProgress>): PlanAnswer }>('control.knowEntry');
const stepOf = binding<(error: Failure, input: ControlInput, session: string | null | undefined) => Step>('control.knowSave');
const target = binding<(error: Failure, input: ControlInput, plans: boolean) => { kind: 'note' | 'todo' | 'plan'; id: string }>('control.knowTarget');
const found = <T>(value: T | null | undefined, kind: string, id: string): T => {
  if (!value) throw new OpenChamberControlError(`${kind} not found: ${id}`, 404);
  return value;
};

async function save(runtime: Runtime, projectId: string, step: Step): Promise<Answer> {
  const stored = async (id: string) => found(await runtime.readPlan(projectId, id), 'Plan', id).path;
  switch (step.step) {
    case 'createNote': return { projectId, note: (await runtime.createNote(projectId, step.value)).note };
    case 'updateNote': return { projectId, note: found(await runtime.updateNote(projectId, step.id, step.value, step.options), 'Note', step.id).note };
    case 'createTodo': return { projectId, todo: (await runtime.createTodo(projectId, step.value)).todo };
    case 'updateTodo': {
      const { todos } = await runtime.updateTodo(projectId, step.id, step.value);
      return { projectId, todo: todos.find(todo => todo.id === step.id) };
    }
    case 'linkPlan': {
      const plan = found((await runtime.setPlanSession(projectId, step.id, step.value))?.plan, 'Plan', step.id);
      return planned(projectId, plan, await stored(step.id));
    }
    case 'createPlan': {
      const { plan } = await runtime.createPlan(projectId, parsePlanMarkdown(step.value.raw));
      return planned(projectId, plan, await stored(plan.id), parsePlanProgress(step.value.raw));
    }
    case 'updatePlan': {
      const { plan } = found(await runtime.updatePlan(projectId, step.id, step.value, step.options), 'Plan', step.id);
      return planned(projectId, plan, await stored(step.id), parsePlanProgress(step.value.raw));
    }
  }
}

export const createProjectKnowledgeActions: typeof API.createProjectKnowledgeActions = ({
  projectContextRuntime: runtime, resolveProjectContextId: resolveOwner, isEnabled, resolveDirectory, showPlan,
}) => ({
  async execute(action, input, contextDirectory, contextSessionId) {
    if (!runtime || !resolveOwner) throw new OpenChamberControlError('Project knowledge is not available on this server', 503);
    if (!await isEnabled()) throw new OpenChamberControlError('The project knowledge tool is turned off in OpenChamber settings', 403);
    const wanted = scope(OpenChamberControlError, input, contextDirectory);
    const directory = wanted.projectId === undefined ? wanted.directory : await resolveDirectory({ projectId: wanted.projectId });
    if (!directory || !path.isAbsolute(directory)) {
      throw new OpenChamberControlError('An absolute project or calling-session directory is required', 400);
    }
    const projectId = asNonEmptyString(await resolveOwner(directory));
    if (!projectId) throw new OpenChamberControlError('Project context owner not found', 404);
    switch (action) {
      case 'knowledge.list': {
        const filter = filterOf(OpenChamberControlError, input);
        return listed(projectId, await runtime.readContext(projectId), filter, runtime.plansDirFor(projectId), path);
      }
      case 'knowledge.save': return save(runtime, projectId, stepOf(OpenChamberControlError, input, contextSessionId));
      case 'knowledge.delete': {
        const { kind, id } = target(OpenChamberControlError, input, false);
        if (kind === 'todo') await runtime.deleteTodo(projectId, id);
        else {
          const { deleted } = kind === 'note' ? await runtime.deleteNote(projectId, id) : await runtime.deletePlan(projectId, id);
          found(deleted, kind === 'note' ? 'Note' : 'Plan', id);
        }
        return { projectId, deleted: true };
      }
      case 'knowledge.show': {
        const { id } = target(OpenChamberControlError, input, true);
        if (!showPlan) throw new OpenChamberControlError('Showing a plan is not available on this server', 503);
        const plan = found(await runtime.readPlan(projectId, id), 'Plan', id);
        const shown = showPlan({ projectId, planId: plan.id, title: plan.title, directory, sessionId: asNonEmptyString(contextSessionId) });
        if (shown === 0) throw new OpenChamberControlError('No OpenChamber window is connected to show the plan', 503);
        return { projectId, planId: plan.id, shown: true };
      }
      default: throw new OpenChamberControlError(`Unsupported project knowledge action: ${action}`, 400);
    }
  },
});
