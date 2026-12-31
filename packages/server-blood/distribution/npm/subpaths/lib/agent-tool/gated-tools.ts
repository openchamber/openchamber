import { z } from 'zod';
import { binding } from '../../native.js';
import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { taskDefinition, workerReport } from '../pools/contracts.js';
import { workerActions } from '../pools/worker-policy.js';
import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';
import { INTERIM_NOTE_ENTRY } from './interim-note.js';
import { REPORT_MAX_MINUTES, REPORT_STATES } from '../dispatch-results/report.js';
import type * as API from '../../../contracts/lib/agent-tool/gated-tools.js';
export { SUBAGENT_CONTEXT_HOOK } from '../dispatch-results/subagent-context.js';
export { INTERIM_NOTE_ENTRY, MODEL_REQUEST_HOOKS };

export const WORKFLOW_ANSWER_PARAMETER_PROPERTIES = {
  answer: { type: 'object', description: 'Your answer, the JSON value matching the schema in your prompt. When that schema is not an object, pass { "value": <your value> }' },
};

export const WORKFLOW_ANSWER_TOOL_DESCRIPTION = 'Hand over your answer when your prompt asks for one matching a JSON Schema. It is checked on the spot: a mismatch says what to fix, so call again until it is accepted, then end your turn.';

export const REPORT_PARAMETER_PROPERTIES = {
  state: { type: 'string', enum: [...REPORT_STATES, 'progress'], description: 'done: the work is finished. waiting: something you started will wake this session. needs-decision: you cannot go on without an answer. failed: something stopped you' },
  summary: { type: 'string', description: 'For the agent that runs this session: brief and to the point, the result or where things stand, in plain words' },
  waitingFor: { type: 'string', description: 'waiting: short phrase for what will wake this session, such as the background command or subagent you started' },
  waitingOn: { type: 'array', items: { type: 'string' }, description: 'waiting: the ids of what will wake this session: a background shell (sh_…), a subagent or session (ses_…), a wait or a workflow run. Left out, the wait is bound to everything this session runs now. You are woken when one of them ends or is gone' },
  minutes: { type: 'integer', minimum: 1, maximum: REPORT_MAX_MINUTES, description: 'waiting: optional estimate for the board. It never triggers a reminder' },
  question: { type: 'string', description: 'needs-decision: the decision you need, in plain text' },
  waitOver: { type: 'boolean', description: 'waiting, needs-decision: true when the previous wait has ended. Otherwise its start time carries across a question and its answer. Waiting on entirely new work starts a new wait' },
};

export const REPORT_TOOL_DESCRIPTION = 'Report where this session stands as the last call of every turn. The owner may defer routine results. Decisions and failures go through immediately. A mismatch says what to fix, so call again until accepted, then end your turn.';

const { $schema: _dialect, ...reportInput } = z.toJSONSchema(workerReport, { io: 'input' });
const { properties: taskFields } = z.toJSONSchema(taskDefinition.pick({
  key: true, title: true, brief: true, acceptance: true, verifies: true, dependsOn: true, followUp: true,
}), { io: 'input' });
const squadParameters = {
  ...reportInput,
  properties: {
    ...reportInput.properties,
    tasks: { type: 'array', items: { type: 'object', properties: taskFields, required: ['key', 'brief'] },
      description: 'Optional role, worker, dependencyConditions, requireAcceptance, maxRework, authority and phases.' },
    decisions: { type: 'array', items: { type: 'object' }, description: 'Coordinator: {key,answer} or {key,decision,reason,attempt?,dependents?}.' },
  },
};
const guidance = "Only for missing squad data or a direct message. Your claim supplies squadId. Coordinator: squad.message {squadId,text} with another squad's ID or exact title reaches its coordinator. Publish a team fact with squad.knowledge {team:true,key,text} or knowledge:[{team:true,key,text}] in your report.";
const workerControl = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: workerActions },
    parameters: {
      type: 'object',
      properties: {
        squadId: { type: 'string' },
        text: { type: 'string' }, team: { type: 'boolean' }, key: { type: 'string' },
        squad: { type: 'object', description: 'result:{key,attempt?}, message:{to:{task|tasks|agent|role|group},text}, knowledge:{knowledge?,query?}. Page with after,limit.' },
      },
    },
  },
  required: ['action', 'parameters'],
};

type Hooks = Pick<typeof API, 'SQUAD_REPORT_HOOK' | 'SQUAD_CLAIM' | 'FETCH_WHEN_SERVER_ANSWERS' | 'REPORT_SUBAGENT_HOOK'>;
const hooks = binding<(guidance: string, control: typeof workerControl, parameters: typeof squadParameters,
  states: typeof REPORT_STATES, report: string, names: typeof MODEL_REQUEST_HOOKS) => Hooks>('core.gatedHooks');
export const { SQUAD_REPORT_HOOK, SQUAD_CLAIM, FETCH_WHEN_SERVER_ANSWERS, REPORT_SUBAGENT_HOOK } =
  hooks(guidance, workerControl, squadParameters, REPORT_STATES, REPORT_TOOL, MODEL_REQUEST_HOOKS);

const deny = binding<(workflow?: boolean, control?: boolean, answer?: string, report?: string) =>
  ReturnType<typeof API.managedPermissionRules>>('core.gatedRules');
export const managedPermissionRules: typeof API.managedPermissionRules = ({ includeWorkflow, includeControl } = {}) =>
  deny(includeWorkflow, includeControl, WORKFLOW_ANSWER_TOOL, REPORT_TOOL);
