import { binding } from '../../native.js';
import { AGENT_TOOL_DYNAMIC_HELPERS, buildAgentToolEntries, OPENCODE_TOOLS_REPLACED_BY_CONTROL } from '../../agent-entries.js';
import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { LEAD_COMPACTION_HOOK } from '../session-lead/agent-tool-plugin.js';
import { LEAD_POLICY_HOOK } from '../session-lead/lead-policy.js';
import { POOL_CALL_NAMES_HOOK } from './pool-call-names.js';
import { MODEL_REQUEST_HOOKS, SQUAD_REPORT_HOOK, SUBAGENT_CONTEXT_HOOK } from './gated-tools.js';
import { toolNamespaces } from './card-tools.js';
import type { createDynamicAgentToolPluginFragment as Create } from '../../../contracts/lib/agent-tool/external-plugin-fragment.js';

const hooks = {
  gated: [WORKFLOW_ANSWER_TOOL, REPORT_TOOL], report: REPORT_TOOL,
  model: MODEL_REQUEST_HOOKS, squad: SQUAD_REPORT_HOOK, policy: LEAD_POLICY_HOOK,
  pool: POOL_CALL_NAMES_HOOK, lead: LEAD_COMPACTION_HOOK, subagent: SUBAGENT_CONTEXT_HOOK,
};
const fragment = binding<(build: typeof buildAgentToolEntries, namespaces: string[], replaced: string[],
  helpers: string, parts: typeof hooks) => ReturnType<typeof Create>>('core.dynamicFragment');
export const createDynamicAgentToolPluginFragment: typeof Create = () =>
  fragment(buildAgentToolEntries, toolNamespaces(), OPENCODE_TOOLS_REPLACED_BY_CONTROL, AGENT_TOOL_DYNAMIC_HELPERS, hooks);
