import { isDeepStrictEqual } from 'node:util';
import type { PermissionRule } from '../opencode/permission-rules.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type { SessionMetadata } from '../session-knowledge/contracts.js';

export const workerActions = ['squad.status', 'squad.result', 'squad.knowledge', 'squad.message', 'squad.messages', 'map.read', 'map.write', 'map.list'];
export const workerTools = ['openchamber', 'openchamber_report'];
export const workerGuidance = 'Use openchamber for your Squad: in execute call tools.openchamber({action,parameters:{squadId,squad}}) without searching for it first, or call it directly if execute is not offered. Its only actions for you are squad.status, squad.result, squad.knowledge, squad.message and squad.messages, and for area maps map.read, map.write and map.list with parameters:{area,map}. Call openchamber_report directly to ask its owner for a decision. The owner arranges any independent review required by the repository once, counting an existing review only if it meets those requirements. Research alone does not require a review. Do not start sessions, subagents, leads, squads or workflows, or ask the user directly.';

export function workerLink(metadata?: SessionMetadata) {
  const link = metadata?.openchamber;
  return isRecord(link) && link.kind === 'workflow-agent' && asNonEmptyString(link.poolId) ? link : null;
}

const restrictedTools = [
  'subagent', 'question', 'opencode_session_*', 'opencode_worktree_*',
  'opencode_automation_*', 'openchamber_schedule', 'openchamber_notify', 'openchamber_workflow',
  'openchamber_workflow_answer', 'openchamber_render', 'openchamber_secret',
];
const rulesFor = (denied: string[]) => [
  ...denied.map((action): PermissionRule => ({ action, resource: '*', effect: 'deny' })),
  ...workerTools.map((action): PermissionRule => ({ action, resource: '*', effect: 'allow' })),
];
const restrictions = rulesFor(restrictedTools);
const restrictionsWithoutCodeMode = rulesFor(['execute', ...restrictedTools]);

function withoutBlock(rules: PermissionRule[], block: PermissionRule[]) {
  const start = rules.findIndex((_, index) => isDeepStrictEqual(rules.slice(index, index + block.length), block));
  return start < 0 ? rules : rules.toSpliced(start, block.length);
}

export function workerPermissions(current: PermissionRule[]) {
  const rules = withoutBlock(current, restrictionsWithoutCodeMode);
  return isDeepStrictEqual(rules.slice(-restrictions.length), restrictions) ? rules : [...rules, ...restrictions];
}
