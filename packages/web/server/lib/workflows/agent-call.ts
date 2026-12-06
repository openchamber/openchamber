import crypto from 'node:crypto';

import { parseWorkTarget } from '../nodes/delegation.js';
import type { WorkTarget } from '../nodes/delegation.js';
import { parseNodeKey } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { isAgentOptions, isWorkflowSchema } from './contracts.js';
import type { AgentOptions, Execution } from './contracts.js';
import { MAX_CALL_NAME_LENGTH } from './sandbox.js';
import type { WorkflowAgentCall } from './sandbox.js';
import type { WorkflowAgent, WorkflowRun } from './store.js';

export const contentHash = (value: JsonValue) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);

export const agentCallKey = ({ prompt, options, occurrence }: WorkflowAgentCall, forkFromSessionId: string | null) => (
  `${contentHash([prompt, options ?? {}, forkFromSessionId])}-${occurrence}`
);

export const agentTurnRequestId = (run: WorkflowRun, record: WorkflowAgent, turn: number) => contentHash([run.id, run.attempt, record.key, turn]);

export const readAgentOptions = (raw: WorkflowAgentCall['options']) => {
  const source = isAgentOptions(raw) ? raw : {};
  const label = asNonEmptyString(source.label);
  const agent = asNonEmptyString(source.agent);
  const model = asNonEmptyString(source.model);
  const options: AgentOptions = {};
  if (label) options.label = label.trim().slice(0, 120);
  if (agent) options.agent = agent.trim();
  if (model) options.model = model.trim();
  if (isWorkflowSchema(source.schema)) options.schema = source.schema;
  let target: WorkTarget | null;
  try {
    target = parseWorkTarget(source.target);
  } catch (error) {
    if (error instanceof OpenChamberControlError) throw new TypeError(String(error.message));
    throw error;
  }
  if (target) options.target = target;
  for (const name of ['id', 'forkFrom'] as const) {
    if (source[name] === undefined) continue;
    const value = asNonEmptyString(source[name]);
    if (!value || value.trim().length > MAX_CALL_NAME_LENGTH) throw new TypeError(`${name} must be a non-empty string of at most ${MAX_CALL_NAME_LENGTH} characters`);
    options[name] = value.trim();
  }
  return options;
};

export const resolveForkSource = (named: Execution['named'], options: AgentOptions) => {
  if (options.id && named.has(options.id) && !named.get(options.id)?.seeded) throw new TypeError(`Duplicate agent id "${options.id}"`);
  const forkFromSessionId = options.forkFrom ? named.get(options.forkFrom)?.sessionId : null;
  if (options.forkFrom && !forkFromSessionId) {
    throw new TypeError(`forkFrom "${options.forkFrom}" must name a successfully completed agent in this run; await its agent() call first`);
  }
  if (options.id) named.set(options.id, { sessionId: null });
  return forkFromSessionId ?? null;
};

export const publishCallName = (named: Execution['named'], options: AgentOptions, record: WorkflowAgent) => {
  if (options.id && record?.state === 'completed' && record.sessionId) named.set(options.id, { sessionId: record.sessionId });
};

export const seedCallNames = (named: Execution['named'], agents: readonly WorkflowAgent[]) => {
  for (const record of agents) {
    if (!record.callName) continue;
    named.set(record.callName, { sessionId: record.state === 'completed' && record.sessionId ? record.sessionId : null, seeded: true });
  }
};

export const agentDirectory = (run: Pick<WorkflowRun, 'directory'>, record: Pick<WorkflowAgent, 'node'> | undefined) => record?.node?.directory ?? run.directory;

export const pendingWorkflowAdmission = (run: WorkflowRun, agent: WorkflowAgent) => {
  const directory = agentDirectory(run, agent);
  const starting = agent.startPending || (agent.state === 'running' && agent.afterIdleId === undefined);
  const pending = agent.pendingFollowUp?.attempt ?? (starting ? 1 : null);
  return pending !== null && parseNodeKey(directory) ? { directory, requestId: agentTurnRequestId(run, agent, pending) } : null;
};
