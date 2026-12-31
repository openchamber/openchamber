import type { PermissionRule } from '../opencode/permission-rules.js';
import type { SessionMetadata } from '../session-knowledge/contracts.js';
export declare const workerActions: string[];
export declare const workerTools: string[];
export declare const workerGuidance = "Use openchamber for your Squad: in execute call tools.openchamber({action,parameters:{squadId,squad}}) without searching for it first, or call it directly if execute is not offered. Its only actions for you are squad.status, squad.result, squad.knowledge, squad.message and squad.messages. Call openchamber_report directly to ask its owner for a decision. The owner arranges any independent review required by the repository once, counting an existing review only if it meets those requirements. Research alone does not require a review. Do not start sessions, subagents, leads, squads or workflows, or ask the user directly.";
export declare function workerLink(metadata?: SessionMetadata): Record<string, unknown> | null;
export declare function workerPermissions(current: PermissionRule[]): PermissionRule[];
