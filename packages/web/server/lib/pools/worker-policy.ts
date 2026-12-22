import { isDeepStrictEqual } from 'node:util';
import type { PermissionRule } from '../opencode/permission-rules.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type { SessionMetadata } from '../session-knowledge/contracts.js';

export const workerActions = ['squad.status', 'squad.result', 'squad.knowledge', 'squad.message', 'squad.messages'];
export const workerTools = ['openchamber', 'openchamber_report'];
export const workerGuidance = 'Use openchamber directly for your Squad and openchamber_report to ask its owner for a decision. The owner arranges any independent review required by the repository once, counting an existing review only if it meets those requirements. Research alone does not require a review. Do not start sessions, subagents, leads, squads or workflows, or ask the user directly.';

export function workerLink(metadata?: SessionMetadata) {
  const link = metadata?.openchamber;
  return isRecord(link) && link.kind === 'workflow-agent' && asNonEmptyString(link.poolId) ? link : null;
}

const restrictedTools = [
  'execute', 'subagent', 'question', 'opencode_session_*', 'opencode_worktree_*',
  'opencode_automation_*', 'openchamber_schedule', 'openchamber_notify', 'openchamber_workflow',
  'openchamber_workflow_answer', 'openchamber_render', 'openchamber_secret',
];
const restrictions: PermissionRule[] = [
  ...restrictedTools.map((action): PermissionRule => ({ action, resource: '*', effect: 'deny' })),
  ...workerTools.map((action): PermissionRule => ({ action, resource: '*', effect: 'allow' })),
];

export function workerPermissions(current: PermissionRule[]) {
  return isDeepStrictEqual(current.slice(-restrictions.length), restrictions) ? current : [...current, ...restrictions];
}
