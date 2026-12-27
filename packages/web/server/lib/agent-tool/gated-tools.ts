import { z } from 'zod';
import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { AREA_PARAMETER_PROPERTIES, LEARNED_PARAMETER } from '../area-maps/actions.js';
import { workerReport } from '../pools/contracts.js';
import { workerActions, workerGuidance } from '../pools/worker-policy.js';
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
  minutes: { type: 'integer', minimum: 1, maximum: REPORT_MAX_MINUTES, description: 'waiting: how long that should take' },
  question: { type: 'string', description: 'needs-decision: the decision you need, in plain text' },
  waitOver: { type: 'boolean', description: 'waiting, needs-decision: true when what you reported waiting for before has come or is no longer needed. Left out, that wait goes on with its first report time and first estimate, also across a question and its answer' },
  land: {
    type: 'object',
    properties: {
      directory: { type: 'string', description: 'Absolute path of the copy that holds your changes, committed or not' },
      message: { type: 'string', description: 'The commit message' },
      args: { type: 'array', items: { type: 'string' }, description: "Extra arguments for the project's own landing command, one entry each. Leave out unless your task names them" },
      proof: { type: 'string', enum: ['lead'], description: '"lead" when the agent that runs you has to judge the work before it lands' },
    },
    required: ['directory', 'message'],
    description: 'done, when finished changes in your copy have to reach the branch: OpenChamber proves and lands them, or returns them to you with the log. Do not land them yourself or wait. Works where the user turned landing on; a refusal says what to do instead',
  },
  map: LEARNED_PARAMETER,
};

export const REPORT_TOOL_DESCRIPTION = 'Report where this session stands as the last call of every turn. The owner may defer routine results. Decisions and failures go through immediately. A mismatch says what to fix, so call again until accepted, then end your turn.';

const { $schema: _dialect, ...squadParameters } = z.toJSONSchema(workerReport, { io: 'input' });
const workerControl = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: workerActions },
    parameters: {
      type: 'object',
      properties: {
        squadId: { type: 'string', description: 'Required for every squad action' },
        area: { type: 'string', description: 'map.write, map.read: the area id' }, map: AREA_PARAMETER_PROPERTIES.map,
        squad: { type: 'object', description: 'squad.status gives a short overview. squad.result returns all results or accepts {key?,attempt?,after?,limit?}. For squad.message use {to:{task:"pin"},text} even for a finished unnamed worker, or {to:{tasks:["pin","pill"]},text}. Read squad.messages with {after?,limit?}. Use squad.knowledge with {knowledge?,query?,after?,limit?}.' },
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
        if (control) draft.tools.openchamber = { ...control, description: ${JSON.stringify(workerGuidance)}, input: ${JSON.stringify(workerControl)} }
        if (!report) return
        draft.tools.openchamber_report = {
          ...report,
          description: "Include state and summary. For progress or waiting add only evidence; waiting also accepts minutes (estimated duration, 1–1440). Send knowledge and tasks in the final report. Knowledge is only for a rule, path or measured number another task needs. What landed, status and commit messages go in summary or evidence. When your prompt came with an area map, the final report says in map:{missing,wrong} what it lacked or had wrong. With done, land:{directory,message} hands finished changes of your copy to OpenChamber, which proves and lands them or returns them to you with the log. With needs-decision use question for a decision or help:{task,reason} to ask the owner for another worker. A help request ends your turn and starts nobody. Use done for completed research, including findings and outcome fail for a negative verdict. Use failed without outcome for a technical failure. After a final report, answer in plain language.",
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
