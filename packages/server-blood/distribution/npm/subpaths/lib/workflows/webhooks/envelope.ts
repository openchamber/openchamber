import { z } from 'zod';
import { openHostSeal } from '../../relay/sealed-box.js';
import type { InboundDelivery } from '../../../../contracts/lib/workflows/webhooks/providers.js';

const header = z.object({ v: z.literal(1), receivedAt: z.number(), headers: z.record(z.string(), z.string()) });
export async function openSealedEvent(blob: Buffer, aad: string, hostPrivateKey: CryptoKey): Promise<InboundDelivery> {
  const bytes = await openHostSeal(blob, hostPrivateKey, 'openchamber-hook-v1', aad);
  const boundary = 4 + bytes.readUInt32BE();
  const { receivedAt, headers } = header.parse(JSON.parse(bytes.toString('utf8', 4, boundary)));
  return { receivedAt, headers, body: bytes.subarray(boundary) };
}
