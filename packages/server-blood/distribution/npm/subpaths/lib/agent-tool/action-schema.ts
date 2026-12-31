import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/agent-tool/action-schema.js';
export type * from '../../../contracts/lib/agent-tool/action-schema.js';

export const CONTROL_TOOL_DESCRIPTION = "OpenChamber projects, sessions and worktrees. One action per call; projectId or directory scope it, default this session's directory. "
  + "Delegate with outcome and authority. Smaller pieces go to the subagent tool. A dispatch returns at once. Use returnResult for a reply from someone else’s session. Leads read lead.board and wake once per assignment unless wakeOnDone:false. Other owners can defer reports with watch.start. "
  + "Use a worktree when requested or to prevent independent edits overwriting each other. Say when you create one. session.moveToWorktree takes this session and carry files to a new branch from the default branch. "
  + "This tool cannot delete sessions or worktrees.";

const schema = binding<{
  (input: API.ActionDefinition, single: true): ReturnType<typeof API.singleActionSchema>;
  (input: readonly API.ActionDefinition[], single: false): ReturnType<typeof API.multiActionSchema>;
}>('core.actionSchema');
export const singleActionSchema: typeof API.singleActionSchema = input => schema(input, true);
export function multiActionSchema(input: readonly [API.ActionDefinition & { action: 'session.create' }, ...API.ActionDefinition[]]): {
  property: { type: string; description: string; enum?: never }; required: string[]; normalize: string;
};
export function multiActionSchema(input: readonly API.ActionDefinition[]): ReturnType<typeof API.multiActionSchema>;
export function multiActionSchema(input: readonly API.ActionDefinition[]): {
  property: { type: string; description: string; enum?: string[] }; required: string[]; normalize: string;
} {
  return schema(input, false);
}
