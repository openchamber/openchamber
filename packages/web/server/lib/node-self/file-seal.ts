import crypto from 'node:crypto';

import { z } from 'zod';

import { importEcdhPublicKey } from '../relay/e2ee.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { RelayPublicJwk } from '../relay/key-store.js';
import { openHostSeal, sealToHost } from '../relay/sealed-box.js';
import { canonicalPublicJwkString, deriveServerId } from '../relay/signing-key.js';
import type { JsonValue } from '../shared/json-values.js';

export const MACHINE_FILE_KEY_ROUTE = '/api/openchamber/node/projects/files/key';
export const SEALED_PROJECT_FILES_CAPABILITY = 'node.project-files.sealed.v1';
export const SEALED_PROJECT_FILES_ROUTE = '/api/openchamber/node/projects/files/sealed-copy';
export const PROJECT_FILES_SEAL_PURPOSE = 'project-files';

export const machineFileKeySchema = z.object({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  y: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
type MachineFileKey = z.infer<typeof machineFileKeySchema>;

const proofSchema = z.object({
  v: z.literal(1),
  serverId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  signingPublicJwk: machineFileKeySchema,
  encryptionPublicJwk: machineFileKeySchema,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
});

const keyStatement = (serverId: string, encryptionPublicJwk: RelayPublicJwk) =>
  `openchamber-machine-file-key-v1.${serverId}.${canonicalPublicJwkString(encryptionPublicJwk)}`;

export const machineFileKeyProof = (identity: RelayIdentity) => ({
  v: 1,
  serverId: identity.serverId,
  signingPublicJwk: machineFileKeySchema.parse(identity.signingPublicJwk),
  encryptionPublicJwk: machineFileKeySchema.parse(identity.hostEncPubJwk),
  signature: identity.sign(keyStatement(identity.serverId, identity.hostEncPubJwk)),
});

export const verifyMachineFileKey = async (proof: string, expectedServerId: string): Promise<MachineFileKey | null> => {
  try {
    const { serverId, signingPublicJwk, encryptionPublicJwk, signature } = proofSchema.parse(JSON.parse(proof));
    if (serverId !== expectedServerId || deriveServerId({ crypto }, signingPublicJwk) !== expectedServerId) return null;
    const key = crypto.createPublicKey({ key: signingPublicJwk, format: 'jwk' });
    const valid = crypto.verify('sha256', Buffer.from(keyStatement(serverId, encryptionPublicJwk)), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
    if (!valid) return null;
    await importEcdhPublicKey(encryptionPublicJwk);
    return encryptionPublicJwk;
  } catch {
    return null;
  }
};

const FILES_DOMAIN = 'openchamber-machine-files-v1';
const associatedData = (serverId: string, purpose: string) => JSON.stringify([serverId, purpose]);

export const createMachineFileSeal = async (serverId: string, key: MachineFileKey) => {
  const publicKey = await importEcdhPublicKey(key);
  return async (payload: JsonValue, purpose: string) => ({
    sealed: (await sealToHost(Buffer.from(JSON.stringify(payload)), publicKey, FILES_DOMAIN, associatedData(serverId, purpose))).toString('base64url'),
  });
};

export const openMachineFilePayload = async (identity: RelayIdentity, sealed: string, purpose: string): Promise<JsonValue> => {
  if (!/^[A-Za-z0-9_-]+$/.test(sealed)) throw new Error('Invalid sealed file payload');
  const wire = Buffer.from(sealed, 'base64url');
  if (wire.toString('base64url') !== sealed) throw new Error('Invalid sealed file payload');
  const plaintext = await openHostSeal(wire, identity.hostEncPrivateKey, FILES_DOMAIN, associatedData(identity.serverId, purpose));
  const decoded: JsonValue = JSON.parse(plaintext.toString('utf8'));
  return decoded;
};
