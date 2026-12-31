import { createSessionLeadServer } from './server.js';
import { startAgentCompaction } from '../agent-context/compaction.js';
import { createSubagentContextCallback } from '../dispatch-results/subagent-context.js';
import { createManagedSessionKnowledgeRuntime } from '../session-knowledge/managed-runtime.js';
import { createTeamRules } from '../session-knowledge/team-rules.js';
import { machineAgentPort } from '../nodes/workflow-agents.js';
import { createContextObligatoryRuntime } from '../context-obligatory/runtime.js';
import { createSessionWarmingRuntime } from '../session-warming/runtime.js';
import { getCheckedOutBranch, getWorktrees, readRenameableGeneratedBranch } from '../git/service.js';
import { createGuestAgentContext } from '../guests/agent-context.js';
import { hasAvailableGuestIcon } from '../guests/catalog.js';
import { createGuestInstructions } from '../guests/instructions.js';
import { extensionsPersistPath } from '../guests/persist.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isString, isRecord } from '../shared/guards.js';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-lead/composition.js';
export type { LeadPools, LeadResults } from '../../../contracts/lib/session-lead/composition.js';
const api = {
  createSessionLeadServer, startAgentCompaction, createSubagentContextCallback, createManagedSessionKnowledgeRuntime,
  createTeamRules, machineAgentPort, createContextObligatoryRuntime, createSessionWarmingRuntime, getCheckedOutBranch,
  getWorktrees, readRenameableGeneratedBranch, createGuestAgentContext, hasAvailableGuestIcon, createGuestInstructions,
  extensionsPersistPath, OpenChamberControlError, isString, isRecord,
};
type Create = typeof API.createSessionContext;
const create = binding<(options: Parameters<Create>[0], deps: typeof api) => ReturnType<Create>>('lead.composition');
export const createSessionContext: Create = options => create(options, api);
