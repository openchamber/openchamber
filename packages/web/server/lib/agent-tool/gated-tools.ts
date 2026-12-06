import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import {
  REPORT_MAX_MINUTES,
  REPORT_STATES,
} from '../dispatch-results/report.js';

export const WORKFLOW_ANSWER_PARAMETER_PROPERTIES = {
  answer: { type: 'object', description: 'Your answer, the JSON value matching the schema in your prompt. When that schema is not an object, pass { "value": <your value> }' },
};

export const WORKFLOW_ANSWER_TOOL_DESCRIPTION = 'Hand over your answer when your prompt asks for one matching a JSON Schema. It is checked on the spot: a mismatch says what to fix, so call again until it is accepted, then end your turn.';

export const REPORT_PARAMETER_PROPERTIES = {
  state: { type: 'string', enum: [...REPORT_STATES], description: 'done: the work is finished. waiting: something you started will wake this session. needs-decision: you cannot go on without an answer. failed: something stopped you' },
  summary: { type: 'string', description: 'For the agent that runs this session: brief and to the point, the result or where things stand, in plain words' },
  waitingFor: { type: 'string', description: 'waiting: short phrase for what will wake this session, such as the background command or subagent you started' },
  waitingOn: { type: 'array', items: { type: 'string' }, description: 'waiting: the ids of what will wake this session: a background shell (sh_…), a subagent or session (ses_…), a wait or a workflow run. Left out, the wait is bound to everything this session runs now. You are woken when one of them ends or is gone' },
  minutes: { type: 'integer', minimum: 1, maximum: REPORT_MAX_MINUTES, description: 'waiting: how long that should take' },
  question: { type: 'string', description: 'needs-decision: the decision you need, in plain text' },
};

export const REPORT_TOOL_DESCRIPTION = 'Report where this session stands, as the last call of every turn: the agent that runs this session acts on the state you give, so it is woken for a result or a question and left alone while you wait. It is checked on the spot: a mismatch says what to fix, so call again until it is accepted, then end your turn.';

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
    await ctx.session.hook("context", async (draft) => {
      if (!draft.tools || !Object.hasOwn(draft.tools, ${JSON.stringify(REPORT_TOOL)})) return
      const session = await ctx.session.get({ sessionID: draft.sessionID }).catch(() => null)
      if (session?.parentID ?? session?.data?.parentID) delete draft.tools[${JSON.stringify(REPORT_TOOL)}]
    })`;

export const managedPermissionRules = ({ includeControl = false, includeWorkflow = false }: { includeControl?: boolean | undefined; includeWorkflow?: boolean | undefined } = {}) => [
  ...(includeWorkflow ? [WORKFLOW_ANSWER_TOOL] : []),
  ...(includeControl ? [REPORT_TOOL] : []),
].map((action) => ({ action, resource: '*', effect: 'deny' }));
