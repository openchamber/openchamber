import crypto from 'node:crypto';
import { z } from 'zod';
import type * as API from '../../../contracts/lib/machine-work/signed-envelope.js';
import { machineFileKeySchema } from '../node-self/file-seal.js';
import { deriveServerId } from '../relay/signing-key.js';
import type { JsonValue } from '../shared/json-values.js';

const envelope = z.object({ key: machineFileKeySchema, body: z.json(), signature: z.string().regex(/^[\w-]{86}$/) });
export const digestEnvelopeBody: typeof API.digestEnvelopeBody = body =>
  crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
function statement(domain: string, sender: string, destination: string, context: string, body: JsonValue) {
  return JSON.stringify([domain, sender, destination, context, digestEnvelopeBody(body)]);
}
export const signEnvelope: typeof API.signEnvelope = (identity, domain, to, context, body) => ({
  body, key: machineFileKeySchema.parse(identity.signingPublicJwk),
  signature: identity.sign(statement(domain, identity.serverId, to, context, body)),
});
export const openEnvelope: typeof API.openEnvelope = (wire, domain, from, to, context) => {
  try {
    const { key, signature, body } = envelope.parse(wire);
    if (deriveServerId({ crypto }, key) !== from) return null;
    const publicKey = crypto.createPublicKey({ format: 'jwk', key });
    const ok = crypto.verify('sha256', Buffer.from(statement(domain, from, to, context, body)),
      { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
    return ok ? body : null;
  } catch { return null; }
};
