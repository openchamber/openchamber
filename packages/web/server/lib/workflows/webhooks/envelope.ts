import { z } from 'zod';

import { openHostSeal } from '../../relay/sealed-box.js';
import type { InboundDelivery } from './providers.js';

const headSchema = z.object({ v: z.literal(1), receivedAt: z.number(), headers: z.record(z.string(), z.string()) });

export const openSealedEvent = async (blob: Buffer, aad: string, hostPrivateKey: CryptoKey): Promise<InboundDelivery> => {
  const plain = await openHostSeal(blob, hostPrivateKey, 'openchamber-hook-v1', aad);
  const headLength = plain.readUInt32BE(0);
  const head = headSchema.parse(JSON.parse(plain.subarray(4, 4 + headLength).toString('utf8')));
  return { receivedAt: head.receivedAt, headers: head.headers, body: plain.subarray(4 + headLength) };
};
