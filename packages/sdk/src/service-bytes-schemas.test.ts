import { describe, expect, test } from 'bun:test';

import {
  decodeServiceTransfer,
  encodeServiceTransfer,
  SERVICE_TRANSFER_HEAD_MAX,
  serviceTransferRequestHeadSchema,
} from './service-bytes-schemas.ts';

const join = (parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const joined = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.byteLength;
  }
  return joined;
};

describe('the body a bytes request travels in', () => {
  test('head and bytes come out as they went in', () => {
    const head = { method: 'PUT', path: '/import', query: { name: 'сесія.zip' }, bytes: true } as const;
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
    const decoded = decodeServiceTransfer(join(encodeServiceTransfer(head, bytes)));
    expect(serviceTransferRequestHeadSchema.parse(decoded?.head)).toEqual(head);
    expect(decoded?.bytes).toEqual(bytes);
    expect(decodeServiceTransfer(join(encodeServiceTransfer({ status: 204 })))).toEqual({ head: { status: 204 }, bytes: new Uint8Array(0) });
  });

  test('a cut, oversized or unreadable head is refused', () => {
    const frame = join(encodeServiceTransfer({ status: 200 }, new Uint8Array(8)));
    expect(decodeServiceTransfer(frame.subarray(0, 3))).toBeNull();
    expect(decodeServiceTransfer(frame.subarray(0, 10))).toBeNull();
    const oversized = new Uint8Array(4 + SERVICE_TRANSFER_HEAD_MAX + 1);
    new DataView(oversized.buffer).setUint32(0, SERVICE_TRANSFER_HEAD_MAX + 1);
    expect(decodeServiceTransfer(oversized)).toBeNull();
    expect(decodeServiceTransfer(new Uint8Array([0, 0, 0, 2, 123, 123]))).toBeNull();
  });
});
