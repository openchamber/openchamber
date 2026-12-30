import { z } from 'zod';
import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { taskDefinition, workerReport } from '../pools/contracts.js';
import { workerActions } from '../pools/worker-policy.js';
import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';
export { SUBAGENT_CONTEXT_HOOK } from '../dispatch-results/subagent-context.js';
import { INTERIM_NOTE_ENTRY, INTERIM_NOTE_HOOK } from './interim-note.js';
import {
  REPORT_MAX_MINUTES,
  REPORT_STATES,
} from '../dispatch-results/report.js';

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

export const SQUAD_REPORT_HOOK = `
      const report = draft.tools.openchamber_report
      const link = (session?.data ?? session)?.metadata?.openchamber
      if (link?.kind === "workflow-agent" && link.poolId && link.poolFence) {
        delete draft.tools.opencode_worktree_remove
        const control = draft.tools.openchamber
        if (control) draft.tools.openchamber = { ...control, description: "Only for missing squad data or a direct message. Your claim supplies squadId. Coordinator: squad.message {squadId,text} with another squad's ID or exact title reaches its coordinator. Publish a team fact with squad.knowledge {team:true,key,text} or knowledge:[{team:true,key,text}] in your report.", input: ${JSON.stringify(workerControl)} }
        if (!report) return
        draft.tools.openchamber_report = {
          ...report,
          description: "Send state and summary. For waiting, coordinators can omit waitingOn or give open member task keys. Members can name a running background job or a teammate's task in waitingOn, or omit it to wait for a message. Use waitingFor to describe the wait, minutes for display, waitOver to replace a wait. Share durable facts in knowledge. After acceptance end with one visible sentence.",
          input: { type: "object", properties: { parameters: ${JSON.stringify(squadParameters)} }, required: ["parameters"] },
        }
      } else if (report?.input?.properties?.parameters) {
        const { input } = report
        const { parameters } = input.properties
        const state = { ...parameters.properties.state, enum: ${JSON.stringify(REPORT_STATES)} }
        const ordinary = { ...parameters, properties: { ...parameters.properties, state } }
        draft.tools.openchamber_report = { ...report, input: { ...input, properties: { ...input.properties, parameters: ordinary } } }
      }`;

export const SQUAD_CLAIM = `
          const session = args.action === "report.send" || args.action?.startsWith?.("squad.")
            ? await ctx.session?.get?.({ sessionID: context.sessionID }) : null
          const link = (session?.data ?? session)?.metadata?.openchamber
          const poolFence = link?.kind === "workflow-agent" ? link.poolFence : undefined`;

export const FETCH_WHEN_SERVER_ANSWERS = `const fetchWhenServerAnswers = async (endpoint, init) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetch(endpoint, init)
    } catch (error) {
      if (init.signal?.aborted || attempt >= 120) throw error
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
}

`;

export const REPORT_SUBAGENT_HOOK = `
    const removeReportFromSubagents = async (draft) => {
      if (!draft.tools || !Object.hasOwn(draft.tools, ${JSON.stringify(REPORT_TOOL)})) return
      const session = await ctx.session.get({ sessionID: draft.sessionID }).catch(() => null)
      if (session?.parentID ?? session?.data?.parentID) delete draft.tools[${JSON.stringify(REPORT_TOOL)}]${SQUAD_REPORT_HOOK}
    }
    for (const name of ${JSON.stringify(MODEL_REQUEST_HOOKS)}) await ctx.session.hook(name, removeReportFromSubagents)${INTERIM_NOTE_HOOK}`;

export const managedPermissionRules = ({ includeControl = false, includeWorkflow = false }: { includeControl?: boolean | undefined; includeWorkflow?: boolean | undefined } = {}) => [
  ...(includeWorkflow ? [WORKFLOW_ANSWER_TOOL] : []),
  ...(includeControl ? [REPORT_TOOL] : []),
].map((action) => ({ action, resource: '*', effect: 'deny' }));
