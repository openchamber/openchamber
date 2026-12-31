import { createTurnBoundaryOrder as createOrder } from '@openchamber/ui/src/lib/opencode/wire-admission.ts';
import type { OpenCodeEvent } from '@opencode/client';

function isSequenced(value: unknown): value is OpenCodeEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('durable' in value) || !('data' in value)) return false;
  const { durable, data } = value;
  return !!durable && typeof durable === 'object' && !Array.isArray(durable)
    && 'aggregateID' in durable && typeof durable.aggregateID === 'string'
    && 'seq' in durable && typeof durable.seq === 'number'
    && !!data && typeof data === 'object' && !Array.isArray(data);
}

export function createTurnBoundaryOrder() {
  const check = createOrder();
  return (value: unknown) => isSequenced(value) && check(value);
}
