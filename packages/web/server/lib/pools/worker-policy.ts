import { isDeepStrictEqual } from 'node:util';
import type { PermissionRule } from '../opencode/permission-rules.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type { SessionMetadata } from '../session-knowledge/contracts.js';

export const workerActions = ['squad.status', 'squad.result', 'squad.knowledge', 'squad.message', 'squad.messages'];
export const workerTools = ['openchamber', 'openchamber_report'];
export const workerGuidance = 'Use the supplied inputs. Do not look up tools, poll or read other sessions. Only for missing data call tools.openchamber({action,parameters:{squad}}) in execute or openchamber directly. Your claim identifies the squad. The owner arranges review in manual squads, otherwise the coordinator does. Never delegate or ask the user. Report directly with openchamber_report.';

export function workerLink(metadata?: SessionMetadata) {
  const link = metadata?.openchamber;
  return isRecord(link) && link.kind === 'workflow-agent' && asNonEmptyString(link.poolId) ? link : null;
}

const earlierRestrictedTools = [
  'subagent', 'question', 'opencode_session_*', 'opencode_worktree_*',
  'opencode_automation_*', 'openchamber_schedule', 'openchamber_notify', 'openchamber_workflow',
  'openchamber_workflow_answer', 'openchamber_render', 'openchamber_secret',
];
const restrictedTools = [...earlierRestrictedTools, 'opencode_api'];
const rulesFor = (denied: string[]) => [
  ...denied.map((action): PermissionRule => ({ action, resource: '*', effect: 'deny' })),
  ...workerTools.map((action): PermissionRule => ({ action, resource: '*', effect: 'allow' })),
];
const restrictions = rulesFor(restrictedTools);
const earlierRestrictions = [rulesFor(['execute', ...earlierRestrictedTools]), rulesFor(earlierRestrictedTools)];

function withoutBlock(rules: PermissionRule[], block: PermissionRule[]) {
  const start = rules.findIndex((_, index) => isDeepStrictEqual(rules.slice(index, index + block.length), block));
  return start < 0 ? rules : rules.toSpliced(start, block.length);
}

export function workerPermissions(current: PermissionRule[]) {
  const rules = earlierRestrictions.reduce(withoutBlock, current);
  return isDeepStrictEqual(rules.slice(-restrictions.length), restrictions) ? rules : [...rules, ...restrictions];
}
