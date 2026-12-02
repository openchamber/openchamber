import type { JsonValue } from '../shared/json-values.js';

function replySegment(id: JsonValue | undefined): JsonValue {
  try {
    return String(id);
  } catch {
    return id ?? null;
  }
}

export function permissionRequestKey(sessionId: JsonValue | undefined, permissionId: JsonValue): string {
  return JSON.stringify([replySegment(sessionId), replySegment(permissionId)]);
}
