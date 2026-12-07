import { z } from 'zod';

import {
  GUEST_SERVICE_BYTES_TIMEOUT_MS,
  resolveHostRequestErrorCode,
  type ServiceStatus,
  type GuestRequest,
  type GuestRequestResult,
  type GuestServiceBytesResult,
  type GuestServiceRequest,
  type HostRequestErrorCode,
} from '@openchamber/sdk';
import {
  decodeServiceTransfer,
  encodeServiceTransfer,
  serviceTransferResponseHeadSchema,
} from '@openchamber/sdk/schemas';

import { runtimeFetch } from '@/lib/runtime-fetch';

import type { GuestRequestProxyResult } from './oauth';

const requestResultSchema = z.object({
  status: z.number().int().min(100).max(599),
  body: z.string(),
});

const requestFailureSchema = z.object({
  error: z.string().min(1),
  message: z.string().min(1).optional(),
});

const serviceStatusSchema = z.object({
  status: z.enum(['stopped', 'starting', 'ready', 'failed']),
});

type GuestServiceProxyFailure = { ok: false; code: HostRequestErrorCode; message: string };

export type GuestServiceProxyResult =
  | { ok: true; result: GuestRequestResult | GuestServiceBytesResult }
  | GuestServiceProxyFailure;

const requestFailed = (
  code: HostRequestErrorCode,
  message: string,
): GuestServiceProxyFailure => ({ ok: false, code, message });

const parseGuestServiceProxyFailure = async (response: Response): Promise<GuestServiceProxyFailure> => {
  const parsed = requestFailureSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    return requestFailed('HOST_REJECTED', 'Request failed.');
  }
  return requestFailed(
    resolveHostRequestErrorCode(parsed.data.error),
    parsed.data.message ?? parsed.data.error,
  );
};

const parseGuestServiceProxyResponse = async (
  response: Response,
): Promise<GuestRequestProxyResult> => {
  if (!response.ok) {
    return parseGuestServiceProxyFailure(response);
  }
  const body = await response.json().catch(() => null);
  const parsed = requestResultSchema.safeParse(body);
  if (!parsed.success) {
    return requestFailed('HOST_REJECTED', 'Request failed.');
  }
  return { ok: true, result: parsed.data };
};

export const proxyGuestServiceRequest = async (
  guestId: string,
  request: GuestRequest,
  viewerId?: string,
): Promise<GuestRequestProxyResult> => {
  try {
    const response = await runtimeFetch(`/api/guests/${guestId}/service/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(viewerId ? { ...request, viewerId } : request),
    });
    return parseGuestServiceProxyResponse(response);
  } catch {
    return requestFailed('HOST_REJECTED', 'Request failed.');
  }
};

const proxyGuestServiceTransfer = async (
  guestId: string,
  { bytes, ...request }: GuestServiceRequest,
  viewerId: string | undefined,
  timeoutMs: number,
): Promise<GuestServiceProxyResult> => {
  const waitOver = new AbortController();
  const timer = setTimeout(() => waitOver.abort(), timeoutMs);
  try {
    const response = await runtimeFetch(`/api/guests/${guestId}/service/transfer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      signal: waitOver.signal,
      body: new Blob(encodeServiceTransfer({
        ...request,
        ...(bytes ? { bytes: true as const } : {}),
        ...(viewerId ? { viewerId } : {}),
      }, bytes)),
    });
    if (response.status === 413) {
      return requestFailed('FILE_TOO_LARGE', 'The server refused the bytes as too large.');
    }
    if (!response.ok) {
      return parseGuestServiceProxyFailure(response);
    }
    const frame = decodeServiceTransfer(new Uint8Array(await response.arrayBuffer()));
    const head = frame ? serviceTransferResponseHeadSchema.safeParse(frame.head).data : undefined;
    if (!frame || !head) {
      return requestFailed('HOST_REJECTED', 'Request failed.');
    }
    return request.responseType === 'bytes'
      ? { ok: true, result: { status: head.status, bytes: frame.bytes.slice() } }
      : { ok: true, result: { status: head.status, body: new TextDecoder('utf-8', { ignoreBOM: true }).decode(frame.bytes) } };
  } catch {
    return requestFailed('HOST_REJECTED', 'Request failed.');
  } finally {
    clearTimeout(timer);
  }
};

export const proxyPanelServiceRequest = (
  guestId: string,
  request: GuestServiceRequest,
  viewerId?: string,
  bytesTimeoutMs: number = GUEST_SERVICE_BYTES_TIMEOUT_MS,
): Promise<GuestServiceProxyResult> => (
  request.bytes !== undefined || request.responseType === 'bytes'
    ? proxyGuestServiceTransfer(guestId, request, viewerId, bytesTimeoutMs)
    : proxyGuestServiceRequest(guestId, { method: request.method, path: request.path, query: request.query, body: request.body }, viewerId)
);

export const loadGuestServiceStatus = async (
  guestId: string,
): Promise<{ ok: true; result: { status: ServiceStatus } } | { ok: false; code: HostRequestErrorCode; message: string }> => {
  try {
    const response = await runtimeFetch(`/api/guests/${guestId}/service/status`);
    if (!response.ok) {
      return { ok: false, code: 'NO_SERVICE', message: 'No service for this extension.' };
    }
    const parsed = serviceStatusSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      return { ok: false, code: 'HOST_REJECTED', message: 'Service status was empty.' };
    }
    return { ok: true, result: parsed.data };
  } catch {
    return { ok: false, code: 'HOST_REJECTED', message: 'Could not read service status.' };
  }
};

const serviceFailureSchema = z.object({
  failure: z.object({ at: z.number(), output: z.string() }).nullable(),
});

export const loadGuestServiceFailure = async (guestId: string): Promise<{ at: number; output: string } | null> => {
  try {
    const response = await runtimeFetch(`/api/guests/${guestId}/service/failure`);
    if (!response.ok) return null;
    return serviceFailureSchema.safeParse(await response.json().catch(() => null)).data?.failure ?? null;
  } catch {
    return null;
  }
};

const socketOverrideResultSchema = z.object({
  guest: z.object({
    id: z.string().min(1),
  }).passthrough(),
});

export const setGuestServiceSocketPath = async (
  guestId: string,
  socketId: string,
  socketPath: string | null,
): Promise<boolean> => {
  try {
    const response = await runtimeFetch(`/api/guests/${guestId}/service/sockets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: socketId, path: socketPath }),
    });
    if (!response.ok) {
      return false;
    }
    const parsed = socketOverrideResultSchema.safeParse(await response.json().catch(() => null));
    return parsed.success;
  } catch {
    return false;
  }
};
