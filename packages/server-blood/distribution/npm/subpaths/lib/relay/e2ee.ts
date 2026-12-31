import { createHostHandshake as host } from '@openchamber/ui/src/lib/relay/handshake.ts';
import { RelayCryptoError } from '@openchamber/ui/src/lib/relay/crypto.ts';
import { RelayCloseCode as codes } from '@openchamber/ui/src/lib/relay/protocol.ts';

export {
  base64UrlToBytes, bytesToBase64Url, createFrameDecryptor, createFrameEncryptor,
  deriveSessionKeys, exportPublicKeyJwk, generateEcdhKeyPair, generateHandshakeNonce, importEcdhPublicKey,
} from '@openchamber/ui/src/lib/relay/crypto.ts';
export { MAX_PLAINTEXT_FRAME_BYTES, RELAY_PROTOCOL_VERSION } from '@openchamber/ui/src/lib/relay/protocol.ts';

export const RelayCloseCode = {
  ControlReplaced: codes.ControlReplaced,
  RekeyMismatch: codes.RekeyMismatch,
  ChannelFailure: codes.ChannelFailure,
};

export async function importEcdhPrivateKey(jwk: JsonWebKey) {
  try {
    return await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  } catch {
    throw new RelayCryptoError('invalid ECDH private key JWK');
  }
}

export function createHostHandshake(key: CryptoKey, options: { batch?: boolean; flowControl?: boolean; compact?: boolean } = {}) {
  const session = host(key, options);
  let reply: string | undefined;
  return {
    get established() { return session.established; },
    async handleText(raw: string) {
      const action = await session.handleText(raw);
      if (action.type === 'send-text' && reply) return { ...action, text: reply };
      if (action.type !== 'established') return action;
      const compact = options.compact !== false && JSON.parse(raw).compact === true;
      reply = compact && action.replyText
        ? JSON.stringify({ ...JSON.parse(action.replyText), compact })
        : action.replyText;
      return { ...action, compact, replyText: reply };
    },
  };
}
