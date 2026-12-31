import { binding } from './native.js';
import * as fields from './agent-fields.js';
import * as notices from './agent-notices.js';
import * as actions from './lib/openchamber-control/actions.js';
import * as gated from './lib/agent-tool/gated-tools.js';
import * as wait from './lib/agent-tool/answer-wait-plugin.js';
import * as render from './lib/agent-tool/render-tool.js';
import { singleActionSchema, multiActionSchema } from './lib/agent-tool/action-schema.js';
import { SECRET_RUN_FIELDS } from './lib/agent-tool/action-parameters.js';
import { SECRET_PARAMETER_PROPERTIES, SECRET_TOOL_DESCRIPTION } from './lib/agent-tool/secret-tool.js';
import { SHARE_TOOL_PARAMETER } from './lib/share-pages/share-input.js';
import { ACTIONS_PARAMETER_PROPERTIES, ACTIONS_TOOL_DESCRIPTION } from './lib/agent-tool/actions-tool.js';
import { WORKFLOW_PARAMETER_PROPERTIES } from './lib/agent-tool/workflow-guide.js';
import { refusalThrownInScript } from './lib/session-lead/agent-tool-plugin.js';
import { cardTool } from './lib/agent-tool/card-tools.js';
import { KNOWLEDGE_TOOL_DESCRIPTION, PLAN_SAVE_NOTE_HELPER } from './lib/agent-tool/knowledge-guidance.js';
import { POOL_CALL_NAMES_HELPER } from './lib/agent-tool/pool-call-names.js';
import type * as API from '../contracts/lib/agent-tool/runtime.js';

export const OPENCODE_TOOLS_REPLACED_BY_CONTROL = ['opencode_worktree_create', 'opencode_models'];
const helpers = binding<(fetch: string, plan: string, pool: string) => string>('core.dynamicHelpers');
export const AGENT_TOOL_DYNAMIC_HELPERS = helpers(gated.FETCH_WHEN_SERVER_ANSWERS, PLAN_SAVE_NOTE_HELPER, POOL_CALL_NAMES_HELPER);
export const catalog = {
  control: {
    flag: 'includeControl', name: 'openchamber', codeMode: true,
    description: fields.CONTROL_TOOL_DESCRIPTION, fields: fields.CONTROL_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_AGENT_TOOL_ACTION_DEFINITIONS,
  },
  report: {
    name: actions.REPORT_TOOL, codeMode: false,
    description: gated.REPORT_TOOL_DESCRIPTION, fields: gated.REPORT_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_REPORT_ACTION_DEFINITIONS,
  },
  schedule: {
    flag: 'includeSchedule', name: 'openchamber_schedule', codeMode: true,
    description: fields.SCHEDULE_TOOL_DESCRIPTION, fields: fields.SCHEDULE_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_SCHEDULE_ACTION_DEFINITIONS,
  },
  web: {
    flag: 'includeWeb', name: 'openchamber_web', codeMode: true,
    description: fields.WEB_TOOL_DESCRIPTION, fields: fields.WEB_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_WEB_ACTION_DEFINITIONS,
  },
  memory: {
    flag: 'includeMemory', name: 'openchamber_memory', codeMode: true,
    description: fields.MEMORY_TOOL_DESCRIPTION, fields: fields.MEMORY_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_MEMORY_ACTION_DEFINITIONS,
  },
  knowledge: {
    flag: 'includeKnowledge', name: 'openchamber_knowledge', codeMode: true,
    description: KNOWLEDGE_TOOL_DESCRIPTION, fields: fields.KNOWLEDGE_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_KNOWLEDGE_ACTION_DEFINITIONS,
  },
  notify: {
    flag: 'includeNotify', name: 'openchamber_notify', codeMode: true,
    description: fields.NOTIFY_TOOL_DESCRIPTION, fields: fields.NOTIFY_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_NOTIFY_ACTION_DEFINITIONS,
  },
  render: {
    flag: 'includeRender', name: 'openchamber_render', codeMode: false,
    description: fields.RENDER_TOOL_DESCRIPTION, fields: fields.RENDER_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_RENDER_ACTION_DEFINITIONS,
    wait: wait.answerWaitSetup('args.awaitAnswer === true'),
    cancel: wait.answerClosedInChat(notices.RENDER_PAGE_CLOSED_IN_CHAT_NOTE) + wait.answerConnectionLost(notices.RENDER_PAGE_CONNECTION_LOST_NOTE),
  },
  secret: {
    flag: 'includeSecret', name: 'openchamber_secret', codeMode: false,
    description: SECRET_TOOL_DESCRIPTION, fields: SECRET_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_SECRET_ACTION_DEFINITIONS,
    wait: wait.answerWaitSetup('args.action !== "secret.list" && (args.action !== "secret.forget" || args.saved === true)'),
    cancel: wait.answerClosedInChat(notices.SECRET_REQUEST_CLOSED_IN_CHAT_NOTE) + wait.answerConnectionLost(notices.SECRET_CONNECTION_LOST_NOTE),
  },
  image: {
    flag: 'includeImage', name: 'openchamber_image', codeMode: false,
    description: fields.IMAGE_TOOL_DESCRIPTION, fields: fields.IMAGE_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_IMAGE_ACTION_DEFINITIONS,
  },
  usage: {
    flag: 'includeUsage', name: 'openchamber_usage', codeMode: true,
    description: fields.USAGE_TOOL_DESCRIPTION, fields: fields.USAGE_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_USAGE_ACTION_DEFINITIONS,
  },
  terminal: {
    flag: 'includeTerminal', name: 'openchamber_terminal', codeMode: true,
    description: fields.TERMINAL_TOOL_DESCRIPTION, fields: fields.TERMINAL_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_TERMINAL_ACTION_DEFINITIONS,
  },
  actions: {
    flag: 'includeActions', name: 'openchamber_actions', codeMode: true,
    description: ACTIONS_TOOL_DESCRIPTION, fields: ACTIONS_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_PROJECT_ACTIONS_ACTION_DEFINITIONS,
  },
  workflow: {
    flag: 'includeWorkflow', name: 'openchamber_workflow', codeMode: false,
    description: fields.WORKFLOW_TOOL_DESCRIPTION, fields: WORKFLOW_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_WORKFLOW_ACTION_DEFINITIONS,
  },
  answer: {
    name: actions.WORKFLOW_ANSWER_TOOL, codeMode: false,
    description: gated.WORKFLOW_ANSWER_TOOL_DESCRIPTION, fields: gated.WORKFLOW_ANSWER_PARAMETER_PROPERTIES,
    definitions: actions.OPENCHAMBER_WORKFLOW_ANSWER_ACTION_DEFINITIONS,
  },
};
const parts = {
  cardTool, singleActionSchema, multiActionSchema,
  share: SHARE_TOOL_PARAMETER, shareSentence: fields.RENDER_TOOL_SHARE_SENTENCE,
  shareFoldBlock: render.shareFoldBlock, shareFields: render.SHARE_FIELDS,
  secretFields: SECRET_RUN_FIELDS, titles: actions.AGENT_TOOL_ACTION_TITLES,
  claim: gated.SQUAD_CLAIM,
  accepted: render.REPORT_RENDER_ACCEPTED, refusal: refusalThrownInScript,
  version: wait.TOOL_SCHEMA_VERSION, FETCH_TIMEOUT: wait.ANSWER_FETCH_TIMEOUT,
  METADATA: wait.ANSWER_METADATA, WAIT_RELEASE: wait.ANSWER_WAIT_RELEASE,
};
type Build = typeof API.buildAgentToolEntries;
const build = binding<(options: Required<API.PluginOptions>, rows: typeof catalog, text: typeof parts) =>
  ReturnType<Build>>('core.toolEntries');
export const buildAgentToolEntries: Build = options => build(options, catalog, parts);
