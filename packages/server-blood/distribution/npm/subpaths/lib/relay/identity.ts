import { canonicalPublicJwkString, deriveServerId, getOrCreateRelaySigningKeypair, signRelayMessage } from './signing-key.js';
import { exportPublicKeyJwk, generateEcdhKeyPair, importEcdhPrivateKey } from './e2ee.js';
import type { RelayIdentity } from '../../../contracts/lib/relay/identity.js';
import type { RelaySigningDependencies } from '../../../contracts/lib/relay/signing-key.js';

export function createRelayIdentityRuntime(deps: RelaySigningDependencies) {
  const { relayKeyStore } = deps;
  let cached: { generation: number; identity: RelayIdentity } | undefined;
  return {
    async getRelayIdentity() {
      const generation = relayKeyStore.generation();
      if (cached?.generation === generation) return cached.identity;
      const signing = await getOrCreateRelaySigningKeypair(deps);
      const serverId = deriveServerId(deps, signing.publicJwk);
      const encryption = await relayKeyStore.getOrCreate('encryption', async () => {
        console.warn('[relay-identity] Generating NEW relay encryption keypair (E2EE trust anchor changes; previously paired devices must re-pair)');
        const pair = await generateEcdhKeyPair();
        return {
          privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
          publicJwk: await exportPublicKeyJwk(pair.publicKey),
        };
      });
      const pk = Buffer.from(canonicalPublicJwkString(signing.publicJwk)).toString('base64url');
      const sign = (message: string) => signRelayMessage(deps, signing.privateKey, message);
      const identity: RelayIdentity = {
        serverId, hostEncPubJwk: encryption.publicJwk,
        hostEncPrivateKey: await importEcdhPrivateKey(encryption.privateJwk),
        signingPublicJwk: signing.publicJwk, sign,
        signRelayAuth(role, connectionId) {
          const ts = Date.now();
          return { ts, sig: sign(`${ts}.${serverId}.${role}.${connectionId ?? ''}`), pk };
        },
      };
      cached = { generation, identity };
      return identity;
    },
  };
}
