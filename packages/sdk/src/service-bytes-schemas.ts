import { z } from 'zod';

import { GUEST_REQUEST_BODY_MAX, GUEST_REQUEST_PATH_MAX, isGuestRequestPath } from './contract.ts';
import { GUEST_SERVICE_BYTES_MAX } from './service-bytes.ts';

const requestTarget = {
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: z.string().trim().min(1).max(GUEST_REQUEST_PATH_MAX).refine(isGuestRequestPath),
  query: z.record(z.string().min(1).max(128), z.string().max(2_000)).optional(),
  body: z.string().max(GUEST_REQUEST_BODY_MAX).optional(),
  responseType: z.enum(['text', 'bytes']).optional(),
};
const bytesNeedOwnBody = (request: { method: string; body?: string | undefined; bytes?: Uint8Array | true | undefined }): boolean => (
  request.bytes === undefined || (request.body === undefined && request.method !== 'GET')
);

// external: https://html.spec.whatwg.org/multipage/structured-data.html#structured-deserialize Typed arrays are reconstructed in the receiving realm, so instanceof accepts postMessage bytes.
const serviceBytesSchema = z.instanceof(Uint8Array).refine((bytes) => bytes.byteLength <= GUEST_SERVICE_BYTES_MAX);

export const serviceRequestPayloadSchema = z.object({ ...requestTarget, bytes: serviceBytesSchema.optional() }).refine(bytesNeedOwnBody);

export const serviceBytesResultPayloadSchema = z.object({
  status: z.number().int().min(100).max(599),
  bytes: serviceBytesSchema,
});

export const SERVICE_TRANSFER_HEAD_MAX = 262_144;

export const serviceTransferRequestHeadSchema = z.object({
  ...requestTarget,
  bytes: z.literal(true).optional(),
  viewerId: z.string().min(1).max(128).optional(),
}).refine(bytesNeedOwnBody);

export const serviceTransferResponseHeadSchema = z.object({
  status: z.number().int().min(100).max(599),
});

export type ServiceTransferRequestHead = z.infer<typeof serviceTransferRequestHeadSchema>;
type ServiceTransferResponseHead = z.infer<typeof serviceTransferResponseHeadSchema>;

export const encodeServiceTransfer = (
  head: ServiceTransferRequestHead | ServiceTransferResponseHead,
  bytes?: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer>[] => {
  const json = new TextEncoder().encode(JSON.stringify(head));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, json.byteLength);
  return bytes ? [length, json, bytes] : [length, json];
};

export const decodeServiceTransfer = <Backing extends ArrayBufferLike>(
  frame: Uint8Array<Backing>,
): { head: unknown; bytes: Uint8Array<Backing> } | null => {
  if (frame.byteLength < 4) return null;
  const length = new DataView(frame.buffer, frame.byteOffset, 4).getUint32(0);
  if (length > SERVICE_TRANSFER_HEAD_MAX || frame.byteLength < 4 + length) return null;
  try {
    const head: unknown = JSON.parse(new TextDecoder().decode(frame.subarray(4, 4 + length)));
    return { head, bytes: frame.subarray(4 + length) };
  } catch {
    return null;
  }
};
