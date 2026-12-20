import { clampLength } from './scheduled-task-state.js';
import { asNonEmptyString, isString } from '../shared/object-guards.js';
import type { ScheduledTaskExecution, ScheduledTaskInput } from './contracts.js';
import { MAX_TASK_CHECK_LENGTH, MAX_TASK_PROMPT_LENGTH } from './task-text-limits.js';

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
const hasExecutionFields = (value: unknown): value is { prompt?: unknown; check?: unknown; checkOnChange?: unknown; providerID?: unknown; modelID?: unknown; variant?: unknown; agent?: unknown; goalEnabled?: unknown; permissionAutoAccept?: unknown; useDefaults?: unknown; goalTokenBudget?: unknown } =>
  Boolean(value) && typeof value === 'object';

export const normalizeExecution = (value: ScheduledTaskInput['execution'], targetSessionId: string | null): ScheduledTaskExecution => {
  if (!hasExecutionFields(value)) {
    throw new Error('execution is required');
  }

  const prompt = clampLength(asNonEmptyString(value.prompt) || '', MAX_TASK_PROMPT_LENGTH);
  if (value.check !== undefined && value.check !== null && !isString(value.check)) throw new Error('execution.check is invalid: expected a shell command string');
  const check = clampLength(asNonEmptyString(value.check)?.trim() || '', MAX_TASK_CHECK_LENGTH);
  const providerID = asNonEmptyString(value.providerID);
  const modelID = asNonEmptyString(value.modelID);
  const variant = asNonEmptyString(value.variant);
  const agent = asNonEmptyString(value.agent);
  const goalEnabled = value.goalEnabled === true;
  const permissionAutoAccept = value.permissionAutoAccept === true;
  const useDefaults = value.useDefaults === true;
  const goalTokenBudget = isFiniteNumber(value.goalTokenBudget)
    && value.goalTokenBudget > 0
    ? Math.floor(value.goalTokenBudget)
    : undefined;

  if (!prompt) {
    throw new Error('execution.prompt is required');
  }
  if (!useDefaults && !targetSessionId && !providerID) {
    throw new Error('execution.providerID is required');
  }
  if (!useDefaults && !targetSessionId && !modelID) {
    throw new Error('execution.modelID is required');
  }
  if (targetSessionId && Boolean(providerID) !== Boolean(modelID)) throw new Error('execution providerID and modelID are required together');

  const execution: ScheduledTaskExecution = { prompt };
  if (check) execution.check = check;
  if (check && value.checkOnChange === true) execution.checkOnChange = true;
  if (providerID && modelID) {
    execution.providerID = providerID;
    execution.modelID = modelID;
  }
  if (useDefaults) execution.useDefaults = true;
  if (variant) execution.variant = variant;
  if (agent) execution.agent = agent;
  if (goalEnabled) execution.goalEnabled = true;
  if (goalEnabled && goalTokenBudget) execution.goalTokenBudget = goalTokenBudget;
  if (permissionAutoAccept) execution.permissionAutoAccept = true;
  return execution;
};
