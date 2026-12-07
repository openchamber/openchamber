import crypto from 'node:crypto';
import { z } from 'zod';

import { MAX_CARRIED_TOTAL_BYTES, IntakeError } from './intake.js';
import { machineFileKeySchema } from '../node-self/file-seal.js';
import type { RelayIdentity } from '../relay/identity.js';
import { deriveServerId } from '../relay/signing-key.js';
import type { JsonValue } from '../shared/json-values.js';

export const MOVE_TRANSCRIPT_BYTES = 32 * 1024 * 1024;
const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;
export const MOVE_WIRE_BYTES = base64Length(MOVE_TRANSCRIPT_BYTES + base64Length(MAX_CARRIED_TOTAL_BYTES) + 4 * 1024 * 1024) + 4096;
export const moveDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const sealedMoveSchema = z.object({ sealed: z.string() });

export const digestMoveData = (body: JsonValue) => crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
export const movePurpose = (action: 'capture' | 'prepare' | 'stage', operation: string) => `session-move-v2:${action}:${operation}`;

const envelopeSchema = z.object({
  body: z.json(),
  key: machineFileKeySchema,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
});

const statement = (from: string, to: string, context: string, digest: string) =>
  JSON.stringify(['openchamber-session-move-v2', from, to, context, digest]);

export function signMoveEnvelope(identity: RelayIdentity, to: string, context: string, body: JsonValue) {
  return {
    body,
    key: machineFileKeySchema.parse(identity.signingPublicJwk),
    signature: identity.sign(statement(identity.serverId, to, context, digestMoveData(body))),
  };
}

export function verifyMoveEnvelope(wire: JsonValue, from: string, to: string, context: string): JsonValue {
  try {
    const { body, key, signature } = envelopeSchema.parse(wire);
    if (deriveServerId({ crypto }, key) === from && crypto.verify(
      'sha256',
      Buffer.from(statement(from, to, context, digestMoveData(body))),
      { key: crypto.createPublicKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    )) return body;
  } catch {
    throw new IntakeError('move_proof_invalid', 'The session move could not verify the other computer’s answer', 409);
  }
  throw new IntakeError('move_proof_invalid', 'The session move could not verify the other computer’s answer', 409);
}

export const moveReceiptSchema = z.object({
  operation: z.uuid(), sessionId: z.string(), digest: moveDigestSchema,
});
