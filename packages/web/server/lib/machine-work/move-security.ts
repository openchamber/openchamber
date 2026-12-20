import { z } from 'zod';

import { MAX_CARRIED_TOTAL_BYTES, IntakeError } from './intake.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { JsonValue } from '../shared/json-values.js';
import { digestEnvelopeBody, openEnvelope, signEnvelope } from './signed-envelope.js';

export const MOVE_TRANSCRIPT_BYTES = 32 * 1024 * 1024;
const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;
export const MOVE_WIRE_BYTES = base64Length(MOVE_TRANSCRIPT_BYTES + base64Length(MAX_CARRIED_TOTAL_BYTES) + 4 * 1024 * 1024) + 4096;
export const moveDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const sealedMoveSchema = z.object({ sealed: z.string() });

export const digestMoveData = digestEnvelopeBody;
export const movePurpose = (action: 'capture' | 'prepare' | 'stage', operation: string) => `session-move-v2:${action}:${operation}`;

const MOVE_DOMAIN = 'openchamber-session-move-v2';

export const signMoveEnvelope = (identity: RelayIdentity, to: string, context: string, body: JsonValue) => signEnvelope(identity, MOVE_DOMAIN, to, context, body);

export function verifyMoveEnvelope(wire: JsonValue, from: string, to: string, context: string): JsonValue {
  const body = openEnvelope(wire, MOVE_DOMAIN, from, to, context);
  if (body === null) throw new IntakeError('move_proof_invalid', 'The session move could not verify the other computer’s answer', 409);
  return body;
}

export const moveReceiptSchema = z.object({
  operation: z.uuid(), sessionId: z.string(), digest: moveDigestSchema,
});
