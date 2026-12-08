import crypto from 'node:crypto';
import { z } from 'zod';

import { machineFileKeySchema } from '../node-self/file-seal.js';
import type { RelayIdentity } from '../relay/identity.js';
import { deriveServerId } from '../relay/signing-key.js';
import type { JsonValue } from '../shared/json-values.js';


const envelopeSchema = z.object({
  body: z.json(),
  key: machineFileKeySchema,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
});

export const digestEnvelopeBody = (body: JsonValue) => crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');

const statement = (domain: string, from: string, to: string, context: string, digest: string) =>
  JSON.stringify([domain, from, to, context, digest]);

export function signEnvelope(identity: RelayIdentity, domain: string, to: string, context: string, body: JsonValue) {
  return {
    body,
    key: machineFileKeySchema.parse(identity.signingPublicJwk),
    signature: identity.sign(statement(domain, identity.serverId, to, context, digestEnvelopeBody(body))),
  };
}

export function openEnvelope(wire: JsonValue, domain: string, from: string, to: string, context: string): JsonValue | null {
  try {
    const { body, key, signature } = envelopeSchema.parse(wire);
    const signed = deriveServerId({ crypto }, key) === from && crypto.verify(
      'sha256',
      Buffer.from(statement(domain, from, to, context, digestEnvelopeBody(body))),
      { key: crypto.createPublicKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    );
    return signed ? body : null;
  } catch {
    return null;
  }
}
