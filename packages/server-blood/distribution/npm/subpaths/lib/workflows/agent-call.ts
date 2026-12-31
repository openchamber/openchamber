import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { parseWorkTarget } from '../../work-target.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isAgentOptions, isWorkflowSchema } from './contracts.js';
import { MAX_CALL_NAME_LENGTH } from './sandbox.js';
import type * as API from '../../../contracts/lib/workflows/agent-call.js';

export const contentHash: typeof API.contentHash = value =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
export const agentCallKey: typeof API.agentCallKey = ({ prompt, options, occurrence }, fork) =>
  `${contentHash([prompt, options ?? {}, fork])}-${occurrence}`;
export const agentTurnRequestId: typeof API.agentTurnRequestId = (run, record, turn) =>
  contentHash([run.id, run.attempt, record.key, turn]);

const options = binding<(raw: unknown, schema: typeof isWorkflowSchema, target: typeof parseWorkTarget,
  limit: number) => ReturnType<typeof API.readAgentOptions>>('workflowHook.agentOptions');
export const readAgentOptions: typeof API.readAgentOptions = raw => {
  try { return options(isAgentOptions(raw) ? raw : {}, isWorkflowSchema, parseWorkTarget, MAX_CALL_NAME_LENGTH); }
  catch (error) {
    if (error instanceof OpenChamberControlError) throw new TypeError(error.message);
    throw error;
  }
};
export const resolveForkSource = binding<typeof API.resolveForkSource>('workflowHook.fork');
export const publishCallName = binding<typeof API.publishCallName>('workflowHook.publish');
export const seedCallNames = binding<typeof API.seedCallNames>('workflowHook.seed');
export const agentDirectory = binding<typeof API.agentDirectory>('workflowHook.directory');
