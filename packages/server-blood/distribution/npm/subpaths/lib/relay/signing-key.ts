import type { KeyObject } from 'node:crypto';
import type { RelayKeyStore } from '../../../contracts/lib/relay/key-store.js';
export { publicKeyJwkFingerprint as canonicalPublicJwkString } from '@openchamber/ui/src/lib/relay/crypto.ts';
import { publicKeyJwkFingerprint } from '@openchamber/ui/src/lib/relay/crypto.ts';

type Provider = { crypto: typeof import('node:crypto') };

export async function getOrCreateRelaySigningKeypair({ crypto, relayKeyStore }: Provider & { relayKeyStore: RelayKeyStore }) {
  const record = await relayKeyStore.getOrCreate('signing', async () => {
    console.warn('[relay-identity] Generating NEW relay signing keypair (serverId changes; previously paired devices must re-pair)');
    const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return { privateJwk: pair.privateKey.export({ format: 'jwk' }), publicJwk: pair.publicKey.export({ format: 'jwk' }) };
  });
  return {
    privateKey: crypto.createPrivateKey({ format: 'jwk', key: { ...record.privateJwk } }),
    publicJwk: record.publicJwk,
  };
}

export function deriveServerId({ crypto }: Provider, key: JsonWebKey) {
  return crypto.createHash('sha256').update(publicKeyJwkFingerprint(key)).digest('base64url');
}

export function signRelayMessage({ crypto }: Provider, key: KeyObject, text: string) {
  return crypto.sign('SHA256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}
