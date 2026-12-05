import { z } from 'zod';

import {
  RELAY_PROTOCOL_VERSION,
  RelayCloseCode,
  bytesToBase64Url,
  createFrameDecryptor,
  createFrameEncryptor,
  deriveSessionKeys,
  exportPublicKeyJwk,
  generateEcdhKeyPair,
  generateHandshakeNonce,
  importEcdhPublicKey,
} from './e2ee.js';
import type { RelayCapabilities, RelayChannel } from './e2ee.js';

export type ClientHandshakeAction =
  | { type: 'established'; channel: RelayChannel; batch: boolean; flowControl: boolean }
  | { type: 'ignore' }
  | { type: 'fail'; closeCode: number; reason: string };

interface HelloMessage {
  t: 'hello';
  v: typeof RELAY_PROTOCOL_VERSION;
  clientPubJwk: Awaited<ReturnType<typeof exportPublicKeyJwk>>;
  nonce: string;
  batch?: true;
  flowControl?: true;
}

const readySchema = z.object({
  t: z.literal('ready'),
  v: z.literal(RELAY_PROTOCOL_VERSION),
  batch: z.unknown(),
  flowControl: z.unknown(),
});

const readReady = (raw: string) => {
  try {
    const parsed = readySchema.safeParse(JSON.parse(raw));
    return parsed.success ? { batch: parsed.data.batch === true, flowControl: parsed.data.flowControl === true } : null;
  } catch {
    return null;
  }
};

export const createClientHandshake = async (hostEncPubJwk: JsonWebKey, options: RelayCapabilities = {}) => {
  const localBatch = options.batch !== false;
  const localFlowControl = options.flowControl !== false;
  const hostPublicKey = await importEcdhPublicKey(hostEncPubJwk);
  const ephemeral = await generateEcdhKeyPair();
  const nonce = generateHandshakeNonce();
  const hello: HelloMessage = {
    t: 'hello',
    v: RELAY_PROTOCOL_VERSION,
    clientPubJwk: await exportPublicKeyJwk(ephemeral.publicKey),
    nonce: bytesToBase64Url(nonce),
  };
  if (localBatch) hello.batch = true;
  if (localFlowControl) hello.flowControl = true;
  let established = false;
  return {
    helloText: JSON.stringify(hello),
    get established() {
      return established;
    },
    async handleText(raw: string): Promise<ClientHandshakeAction> {
      const ready = readReady(raw);
      if (established) {
        if (ready) return { type: 'ignore' };
        return { type: 'fail', closeCode: RelayCloseCode.ChannelFailure, reason: 'plaintext frame on established channel' };
      }
      if (!ready) return { type: 'ignore' };
      const keys = await deriveSessionKeys(ephemeral.privateKey, hostPublicKey, nonce);
      established = true;
      return {
        type: 'established',
        batch: localBatch && ready.batch,
        flowControl: localFlowControl && ready.flowControl,
        channel: {
          encryptor: createFrameEncryptor(keys.clientToHost),
          decryptor: createFrameDecryptor(keys.hostToClient),
        },
      };
    },
  };
};

export type ClientHandshake = Awaited<ReturnType<typeof createClientHandshake>>;
