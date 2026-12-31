import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/routing/safety-action.js';
export type { PermissionEventFields, SafetyAction, ToolCallInput } from '../../../contracts/lib/routing/safety-action.js';

export const jsonValueSchema: typeof API.jsonValueSchema = z.lazy(() => z.union([
  z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema),
]));
export const jsonObjectSchema = z.record(z.string(), jsonValueSchema);
export const actionFromToolCall = binding<typeof API.actionFromToolCall>('routing.tool');
const permission = binding<(event: API.PermissionEventFields, schema: typeof jsonObjectSchema) => API.SafetyAction>('routing.permission');
export const actionFromPermissionEvent: typeof API.actionFromPermissionEvent = event => permission(event, jsonObjectSchema);
export const safetyActionFor: typeof API.safetyActionFor = (event, call) => {
  const action = call?.name === 'write' ? 'edit' : call?.name;
  return (call && action === event.action ? actionFromToolCall(call) : null) ?? actionFromPermissionEvent(event);
};
