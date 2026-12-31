import { z } from 'zod';
import type * as API from '../../../contracts/lib/machine-work/move-security.js';
import { IntakeError, MAX_CARRIED_TOTAL_BYTES } from '../../machine-intake.js';
import { digestEnvelopeBody, openEnvelope, signEnvelope } from './signed-envelope.js';

const domain = 'openchamber-session-move-v2';
const encoded = (size: number) => 4 * Math.ceil(size / 3);
export const MOVE_TRANSCRIPT_BYTES = 32 * 1024 * 1024;
export const MOVE_WIRE_BYTES = 4096 + encoded(MOVE_TRANSCRIPT_BYTES + encoded(MAX_CARRIED_TOTAL_BYTES) + 4 * 1024 * 1024);
export const moveDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const sealedMoveSchema = z.object({ sealed: z.string() });
export const moveReceiptSchema = z.object({ operation: z.uuid(), sessionId: z.string(), digest: moveDigestSchema });
export const digestMoveData = digestEnvelopeBody;
export const movePurpose: typeof API.movePurpose = (action, operation) => `session-move-v2:${action}:${operation}`;
export const signMoveEnvelope: typeof API.signMoveEnvelope = (identity, to, context, body) =>
  signEnvelope(identity, domain, to, context, body);
export const verifyMoveEnvelope: typeof API.verifyMoveEnvelope = (wire, from, to, context) => {
  const data = openEnvelope(wire, domain, from, to, context);
  if (data === null) throw new IntakeError('move_proof_invalid', 'The session move could not verify the other computer’s answer');
  return data;
};
