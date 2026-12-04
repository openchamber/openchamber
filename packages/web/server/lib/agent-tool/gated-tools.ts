import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import {
  REPORT_MAX_MINUTES,
  REPORT_QUESTION_LIMIT,
  REPORT_STATES,
  REPORT_SUMMARY_LIMIT,
  REPORT_WAITING_FOR_LIMIT,
} from '../dispatch-results/report.js';

export const WORKFLOW_ANSWER_PARAMETER_PROPERTIES = {
  answer: { type: 'object', description: 'Your answer, the JSON value matching the schema in your prompt. When that schema is not an object, pass { "value": <your value> }' },
};

export const WORKFLOW_ANSWER_TOOL_DESCRIPTION = 'Hand over your answer when your prompt asks for one matching a JSON Schema. It is checked on the spot: a mismatch says what to fix, so call again until it is accepted, then end your turn.';

export const REPORT_PARAMETER_PROPERTIES = {
  state: { type: 'string', enum: [...REPORT_STATES], description: 'done: the work is finished. waiting: something you started will wake this session. needs-decision: you cannot go on without an answer. failed: something stopped you' },
  summary: { type: 'string', maxLength: REPORT_SUMMARY_LIMIT, description: 'For the agent that runs this session: the result or where things stand, in plain words' },
  waitingFor: { type: 'string', maxLength: REPORT_WAITING_FOR_LIMIT, description: 'waiting: what will wake this session, such as the background command or subagent you started' },
  minutes: { type: 'integer', minimum: 1, maximum: REPORT_MAX_MINUTES, description: 'waiting: how long that should take' },
  question: { type: 'string', maxLength: REPORT_QUESTION_LIMIT, description: 'needs-decision: the decision you need, in plain text' },
};

export const REPORT_TOOL_DESCRIPTION = 'Report where this session stands, as the last call of every turn: the agent that runs this session acts on the state you give, so it is woken for a result or a question and left alone while you wait. It is checked on the spot: a mismatch says what to fix, so call again until it is accepted, then end your turn.';

export const REPORT_SUBAGENT_HOOK = `
    await ctx.session.hook("context", async (draft) => {
      if (!draft.tools || !Object.hasOwn(draft.tools, ${JSON.stringify(REPORT_TOOL)})) return
      const session = await ctx.session.get({ sessionID: draft.sessionID }).catch(() => null)
      if (session?.parentID ?? session?.data?.parentID) delete draft.tools[${JSON.stringify(REPORT_TOOL)}]
    })`;

export const managedPermissionRules = ({ includeControl = false, includeWorkflow = false }: { includeControl?: boolean | undefined; includeWorkflow?: boolean | undefined } = {}) => [
  ...(includeWorkflow ? [WORKFLOW_ANSWER_TOOL] : []),
  ...(includeControl ? [REPORT_TOOL] : []),
].map((action) => ({ action, resource: '*', effect: 'deny' }));
