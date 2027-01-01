import { POOL_CALL_NAMES_HOOK } from './pool-call-names.js';
import { PROMPT_ORIGIN_HOOK } from './prompt-origin.js';
import { SUBAGENT_CONTEXT_HOOK } from '../dispatch-results/subagent-context.js';
import { LEAD_COMPACTION_HOOK } from '../session-lead/agent-tool-plugin.js';
import { LEAD_POLICY_HOOK } from '../session-lead/lead-policy.js';
import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { toolNamespaces } from './card-tools.js';
import { SQUAD_REPORT_HOOK } from './gated-tools.js';
import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';
import {
  AGENT_TOOL_DYNAMIC_HELPERS,
  OPENCODE_TOOLS_REPLACED_BY_CONTROL,
  buildAgentToolEntries,
} from './runtime.js';

const OPENCODE_TOOLS_REPLACED_BY_SCHEDULE = [
  'opencode_automation_create',
  'opencode_automation_list',
  'opencode_automation_pause',
  'opencode_automation_resume',
  'opencode_automation_delete',
  'automation_create',
  'automation_list',
  'automation_pause',
  'automation_resume',
  'automation_delete',
];

// external: https://github.com/anomalyco/opencode/blob/v2.4.1/packages/core/src/tool/plugin/image-generate.ts The image tool is generate_image since 2.4.0, experimental_image_generate before.
const OPENCODE_TOOLS_REPLACED_BY_IMAGE = ['experimental_image_generate', 'generate_image'];

export const createDynamicAgentToolPluginFragment = () => {
  const namespaceLines = toolNamespaces();

  const allEntries = buildAgentToolEntries({
    includeControl: true,
    includeSchedule: true,
    includeWeb: true,
    includeMemory: true,
    includeKnowledge: true,
    includeNotify: true,
    includeRender: true,
    includeShare: false,
    includeImage: true,
    includeSecret: true,
    includeUsage: true,
    includeTerminal: true,
    includeActions: true,
    includeWorkflow: true,
  });

  const renderWithShare = buildAgentToolEntries({
    includeControl: false,
    includeSchedule: false,
    includeWeb: false,
    includeMemory: false,
    includeKnowledge: false,
    includeNotify: false,
    includeRender: true,
    includeShare: true,
    includeImage: false,
    includeSecret: false,
    includeUsage: false,
    includeTerminal: false,
    includeActions: false,
    includeWorkflow: false,
  }).render;

  const blocks = [
    `      for (const existing of tools.list()) {
        const ns = existing.options?.namespace
        if (ns === "browser" || (typeof ns === "string" && ns.startsWith("browser."))) tools.remove(existing.id)
      }`,
    ...namespaceLines,
    `      if (enabled.control) {
        for (const id of ${JSON.stringify(OPENCODE_TOOLS_REPLACED_BY_CONTROL)}) tools.remove(id)
${allEntries.control}      }`,
    `      if (enabled.schedule) {
        for (const id of ${JSON.stringify(OPENCODE_TOOLS_REPLACED_BY_SCHEDULE)}) tools.remove(id)
${allEntries.schedule}      }`,
    `      if (enabled.web) {\n${allEntries.web}      }`,
    `      if (enabled.memory) {\n${allEntries.memory}      }`,
    `      if (enabled.knowledge) {\n${allEntries.knowledge}      }`,
    `      if (enabled.notify) {\n${allEntries.notify}      }`,
    `      if (enabled.render) {
        if (enabled.share) {\n${renderWithShare}        } else {\n${allEntries.render}        }
      }`,
    `      if (enabled.secret) {\n${allEntries.secret}      }`,
    `      if (enabled.image) {
        for (const id of ${JSON.stringify(OPENCODE_TOOLS_REPLACED_BY_IMAGE)}) tools.remove(id)
${allEntries.image}      }`,
    `      if (enabled.usage) {\n${allEntries.usage}      }`,
    `      if (enabled.terminal) {\n${allEntries.terminal}      }`,
    `      if (enabled.actions) {\n${allEntries.actions}      }`,
    `      if (enabled.workflow) {\n${allEntries.workflow}      }`,
  ];

  const hooksSetup = `${LEAD_POLICY_HOOK}
    const gateControlTools = async (draft) => {
      const gated = ${JSON.stringify([WORKFLOW_ANSWER_TOOL, REPORT_TOOL])}.filter((name) => draft.tools && Object.hasOwn(draft.tools, name))
      if (gated.length === 0) return
      const session = await ctx.session.get({ sessionID: draft.sessionID }).catch(() => null)
      const permissions = session?.permissions ?? session?.data?.permissions
      const subagent = Boolean(session?.parentID ?? session?.data?.parentID)
      for (const name of gated) {
        const allowed = Array.isArray(permissions) && permissions.some((rule) => rule?.action === name && rule?.effect === "allow")
        if (!allowed || (subagent && name === ${JSON.stringify(REPORT_TOOL)})) delete draft.tools[name]
      }${SQUAD_REPORT_HOOK}
    }
    for (const name of ${JSON.stringify(MODEL_REQUEST_HOOKS)}) {
      await ctx.session.hook(name, (draft) => {
        if (resolveConnection()?.tools.knowledge) notePlanSaves(draft)
      })
      await ctx.session.hook(name, gateControlTools)
    }
    await ctx.session.hook("prompt", (event) => {
      if (!resolveConnection()) return
      if (isAgentPrompt(event.metadata)) return
      pendingByUser.set(event.messageID, event.sessionID)
      if (event.delivery !== "queue") endWaits(event.sessionID)
    })
    if (ctx.event?.subscribe) {
      followUserPrompts(ctx.event.subscribe({ types: ["session.inbox.delivery.changed", "session.inbox.delivered", "session.inbox.cancelled", "session.deleted"] }))
        .catch((error) => console.warn("[openchamber] stopped following the user's prompts:", error?.message ?? error))
    }${POOL_CALL_NAMES_HOOK}${LEAD_COMPACTION_HOOK}${SUBAGENT_CONTEXT_HOOK}${PROMPT_ORIGIN_HOOK}`;

  return {
    helpers: AGENT_TOOL_DYNAMIC_HELPERS,
    transformBody: blocks.join('\n'),
    hooksSetup,
  };
};
