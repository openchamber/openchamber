import {
  GUEST_REQUEST_RESPONSE_MAX,
  GUEST_SERVICE_BYTES_MAX,
  GUEST_SERVICE_BYTES_TIMEOUT_MS,
  OPENCHAMBER_LOCALE_HEADER,
} from '@openchamber/sdk';
import {
  decodeServiceTransfer,
  encodeServiceTransfer,
  SERVICE_TRANSFER_HEAD_MAX,
  serviceTransferRequestHeadSchema,
} from '@openchamber/sdk/schemas';

import type { Application, Request, Response } from '../shared/http-contracts.js';
import type { findInstalledGuest } from './catalog.js';
import { GuestServiceError, proxyGuestServiceBytes } from './service.js';
import { isString } from './input-guards.js';
import { readGuestUploadBody } from './upload.js';

export const sendServiceRequestFailure = (res: Response, error: GuestServiceError) => {
  const status = ['SERVICE_FAILED', 'REQUEST_FAILED', 'RESPONSE_TOO_LARGE'].includes(error.code) ? 502 : 400;
  return res.status(status).json({ error: error.code, message: error.message });
};

export const withRequesterLocale = (req: Request, headers: Record<string, string> | undefined) => {
  const { locale } = req.query;
  return isString(locale) ? { ...headers, [OPENCHAMBER_LOCALE_HEADER]: locale } : headers;
};

export const registerGuestServiceTransferRoute = (app: Application, {
  persistPath,
  panelIdleStopMs,
  loadGuest,
  surfaceViewerHeaders,
}: {
  persistPath: string;
  panelIdleStopMs: number;
  loadGuest: (id: string | undefined) => ReturnType<typeof findInstalledGuest>;
  surfaceViewerHeaders: (guestId: string, viewerId: string) => Record<string, string> | null;
}) => {
  app.post('/api/guests/:id/service/transfer', async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest?.service) {
        req.resume();
        return res.status(404).json({ error: 'not-found' });
      }
      const upload = await readGuestUploadBody(req, 4 + SERVICE_TRANSFER_HEAD_MAX + GUEST_SERVICE_BYTES_MAX);
      if (!upload.ok) {
        return res.status(upload.status).json({ error: upload.error });
      }
      const frame = decodeServiceTransfer(upload.buffer);
      const head = frame ? serviceTransferRequestHeadSchema.safeParse(frame.head).data : undefined;
      if (!frame || !head || frame.bytes.byteLength > (head.bytes ? GUEST_SERVICE_BYTES_MAX : 0)) {
        return res.status(400).json({ error: 'invalid-request' });
      }
      const wantsBytes = head.responseType === 'bytes';
      const gone = new AbortController();
      res.on('close', () => { if (!res.writableEnded) gone.abort(); });
      const result = await proxyGuestServiceBytes({
        guestId: guest.id,
        guestName: guest.name,
        packageRoot: guest.packageRoot,
        service: guest.service,
        granted: guest.capabilityGrants,
        persistPath,
        idleStopMs: guest.service.keepRunning ? undefined : panelIdleStopMs,
        method: head.method,
        path: head.path,
        query: head.query,
        body: head.bytes ? frame.bytes : head.body,
        accept: wantsBytes ? '*/*' : 'application/json',
        timeoutMs: GUEST_SERVICE_BYTES_TIMEOUT_MS,
        signal: gone.signal,
        responseMax: wantsBytes ? GUEST_SERVICE_BYTES_MAX : GUEST_REQUEST_RESPONSE_MAX,
        headers: withRequesterLocale(req, head.viewerId ? surfaceViewerHeaders(guest.id, head.viewerId) ?? undefined : undefined),
      });
      res.status(200).type('application/octet-stream');
      for (const part of encodeServiceTransfer({ status: result.status })) res.write(part);
      return res.end(result.bytes);
    } catch (error) {
      if (res.destroyed) return undefined;
      if (error instanceof GuestServiceError) return sendServiceRequestFailure(res, error);
      console.error('Failed to proxy guest service transfer:', error);
      return res.status(500).json({ error: 'Failed to proxy guest service request' });
    }
  });
};
