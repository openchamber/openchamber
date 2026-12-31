import crypto from 'node:crypto';
import { z } from 'zod';
import { machineFileKeySchema } from '../nodes/machine-file-key.js';
import { importEcdhPublicKey } from '../relay/e2ee.js';
import { openHostSeal, sealToHost } from '../relay/sealed-box.js';
import { canonicalPublicJwkString, deriveServerId } from '../relay/signing-key.js';
import type { RelayPublicJwk } from '../../../contracts/lib/relay/key-store.js';
import type * as API from '../../../contracts/lib/node-self/file-seal.js';

export { machineFileKeySchema };
export const MACHINE_FILE_KEY_ROUTE = '/api/openchamber/node/projects/files/key';
export const SEALED_PROJECT_FILES_CAPABILITY = 'node.project-files.sealed.v1';
export const SEALED_PROJECT_FILES_ROUTE = '/api/openchamber/node/projects/files/sealed-copy';
export const PROJECT_FILES_SEAL_PURPOSE = 'project-files';
const domain = 'openchamber-machine-files-v1';
const proof = z.object({
  v: z.literal(1), serverId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  signingPublicJwk: machineFileKeySchema, encryptionPublicJwk: machineFileKeySchema,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
});
const statement = (server: string, key: RelayPublicJwk) =>
  `openchamber-machine-file-key-v1.${server}.${canonicalPublicJwkString(key)}`;
export const machineFileKeyProof: typeof API.machineFileKeyProof = identity => ({
  v: 1, serverId: identity.serverId,
  signingPublicJwk: machineFileKeySchema.parse(identity.signingPublicJwk),
  encryptionPublicJwk: machineFileKeySchema.parse(identity.hostEncPubJwk),
  signature: identity.sign(statement(identity.serverId, identity.hostEncPubJwk)),
});
export const verifyMachineFileKey: typeof API.verifyMachineFileKey = async (text, expected) => {
  try {
    const data = proof.parse(JSON.parse(text));
    if (data.serverId !== expected || deriveServerId({ crypto }, data.signingPublicJwk) !== expected) return null;
    const key = crypto.createPublicKey({ format: 'jwk', key: data.signingPublicJwk });
    const signed = Buffer.from(statement(expected, data.encryptionPublicJwk));
    if (!crypto.verify('sha256', signed, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(data.signature, 'base64url'))) return null;
    await importEcdhPublicKey(data.encryptionPublicJwk);
    return data.encryptionPublicJwk;
  } catch { return null; }
};
export const createMachineFileSeal: typeof API.createMachineFileSeal = async (serverId, jwk) => {
  const key = await importEcdhPublicKey(jwk);
  return async (payload, purpose) => {
    const wire = await sealToHost(Buffer.from(JSON.stringify(payload)), key, domain, JSON.stringify([serverId, purpose]));
    return { sealed: wire.toString('base64url') };
  };
};
export const openMachineFilePayload: typeof API.openMachineFilePayload = async (identity, sealed, purpose) => {
  if (!/^[A-Za-z0-9_-]+$/.test(sealed)) throw new Error('Invalid sealed file payload');
  const bytes = Buffer.from(sealed, 'base64url');
  if (bytes.toString('base64url') !== sealed) throw new Error('Invalid sealed file payload');
  const result = await openHostSeal(bytes, identity.hostEncPrivateKey, domain, JSON.stringify([identity.serverId, purpose]));
  return JSON.parse(result.toString('utf8'));
};
