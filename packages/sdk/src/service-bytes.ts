import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import { isGuestRequestPath } from './contract.ts';
import type {
  GuestRequestMethod,
  GuestRequestResult,
  GuestServiceRequestMessage,
  HostRequestErrorCode,
  HostResultPayload,
} from './contract.ts';

export const GUEST_SERVICE_BYTES_MAX = 67_108_864;
export const GUEST_SERVICE_BYTES_TIMEOUT_MS = 300_000;

export type GuestServiceRequest = {
  method: GuestRequestMethod;
  path: string;
  query?: Record<string, string>;
  body?: string;
  bytes?: Uint8Array<ArrayBuffer>;
  responseType?: 'text' | 'bytes';
};

export type GuestServiceBytesResult = {
  status: number;
  bytes: Uint8Array<ArrayBuffer>;
};

export type GuestServiceResult = GuestRequestResult | GuestServiceBytesResult;

export type GuestServiceRequestCall = {
  (request: GuestServiceRequest & { responseType: 'bytes' }): Promise<GuestServiceBytesResult>;
  (request: GuestServiceRequest & { responseType?: 'text' }): Promise<GuestRequestResult>;
  (request: GuestServiceRequest): Promise<GuestServiceResult>;
};

export const isGuestRequestResult = (
  value: HostResultPayload | undefined,
): value is GuestRequestResult => Boolean(value && 'status' in value && 'body' in value && Number.isInteger(value.status));

export const isGuestServiceBytesResult = (
  value: HostResultPayload | undefined,
): value is GuestServiceBytesResult => Boolean(
  value && 'status' in value && 'bytes' in value && Number.isInteger(value.status) && value.bytes instanceof Uint8Array,
);

export const guestServiceRequestCall = (
  send: (message: GuestServiceRequestMessage, timeoutMs?: number) => Promise<HostResultPayload | undefined>,
  nextId: () => string,
  refuse: (code: HostRequestErrorCode, message: string) => Promise<never>,
  rejectBadPath: () => Promise<never>,
  hostMovesBytes: () => boolean,
): GuestServiceRequestCall => {
  function serviceRequest(payload: GuestServiceRequest & { responseType: 'bytes' }): Promise<GuestServiceBytesResult>;
  function serviceRequest(payload: GuestServiceRequest & { responseType?: 'text' }): Promise<GuestRequestResult>;
  function serviceRequest(payload: GuestServiceRequest): Promise<GuestServiceResult>;
  async function serviceRequest(payload: GuestServiceRequest): Promise<GuestServiceResult> {
    if (!isGuestRequestPath(payload.path)) return rejectBadPath();
    const wantsBytes = payload.responseType === 'bytes';
    const binary = payload.bytes !== undefined || wantsBytes;
    if (binary && !hostMovesBytes()) {
      return refuse('UNSUPPORTED', 'This OpenChamber cannot move bytes between a panel and its service.');
    }
    if (payload.bytes !== undefined) {
      if (!(payload.bytes instanceof Uint8Array) || payload.body !== undefined || payload.method === 'GET') {
        return refuse('HOST_REJECTED', 'Send bytes as a Uint8Array, without a body, on a method other than GET.');
      }
      if (payload.bytes.byteLength > GUEST_SERVICE_BYTES_MAX) {
        return refuse('FILE_TOO_LARGE', `Bytes are over ${GUEST_SERVICE_BYTES_MAX}.`);
      }
    }
    const message: GuestServiceRequestMessage = {
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'service-request',
      id: nextId(),
      payload,
    };
    const result = await (binary ? send(message, GUEST_SERVICE_BYTES_TIMEOUT_MS) : send(message));
    if (wantsBytes) {
      if (isGuestServiceBytesResult(result)) return result;
    } else if (isGuestRequestResult(result)) {
      return result;
    }
    return refuse('HOST_REJECTED', 'Host service request result was empty.');
  }
  return serviceRequest;
};
