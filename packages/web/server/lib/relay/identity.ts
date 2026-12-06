
import {
  canonicalPublicJwkString,
  deriveServerId,
  getOrCreateRelaySigningKeypair,
  signRelayMessage,
} from './signing-key.js';
import { exportPublicKeyJwk, generateEcdhKeyPair, importEcdhPrivateKey } from './e2ee.js';
import type { RelaySigningDependencies } from './signing-key.js';
import type { RelayPublicJwk } from './key-store.js';

export interface RelayIdentity {
  serverId: string;
  hostEncPubJwk: RelayPublicJwk;
  hostEncPrivateKey: CryptoKey;
  signingPublicJwk: RelayPublicJwk;
  sign: (message: string) => string;
  signRelayAuth: (role: string, connectionId?: string | null) => { ts: number; sig: string; pk: string };
}

export const createRelayIdentityRuntime = (deps: RelaySigningDependencies) => {
  const { crypto, relayKeyStore } = deps;

  let cachedIdentity: RelayIdentity | null = null;
  let cachedGeneration = -1;

  const getOrCreateEncryptionKeypair = () => relayKeyStore.getOrCreate('encryption', async () => {
    console.warn('[relay-identity] Generating NEW relay encryption keypair (E2EE trust anchor changes; previously paired devices must re-pair)');
    const keyPair = await generateEcdhKeyPair();
    const privateJwk = await globalThis.crypto.subtle.exportKey('jwk', keyPair.privateKey);
    const publicJwk = await exportPublicKeyJwk(keyPair.publicKey);
    return { privateJwk, publicJwk };
  });

  const getRelayIdentity = async (): Promise<RelayIdentity> => {
    const generation = relayKeyStore.generation();
    if (cachedIdentity && cachedGeneration === generation) return cachedIdentity;
    const signing = await getOrCreateRelaySigningKeypair({ crypto, relayKeyStore });
    const serverId = deriveServerId({ crypto }, signing.publicJwk);
    const encryption = await getOrCreateEncryptionKeypair();
    const hostEncPrivateKey = await importEcdhPrivateKey(encryption.privateJwk);
    const pk = Buffer.from(canonicalPublicJwkString(signing.publicJwk), 'utf8').toString('base64url');

    const signRelayAuth: RelayIdentity['signRelayAuth'] = (role, connectionId) => {
      const ts = Date.now();
      const sig = signRelayMessage({ crypto }, signing.privateKey, `${ts}.${serverId}.${role}.${connectionId ?? ''}`);
      return { ts, sig, pk };
    };

    cachedIdentity = {
      serverId,
      hostEncPubJwk: encryption.publicJwk,
      hostEncPrivateKey,
      signingPublicJwk: signing.publicJwk,
      sign: (message) => signRelayMessage({ crypto }, signing.privateKey, message),
      signRelayAuth,
    };
    cachedGeneration = generation;
    return cachedIdentity;
  };

  return { getRelayIdentity };
};
