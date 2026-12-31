import { GUEST_REQUEST_RESPONSE_MAX, GUEST_SERVICE_BYTES_MAX, GUEST_SERVICE_BYTES_TIMEOUT_MS, OPENCHAMBER_LOCALE_HEADER } from '@openchamber/sdk';
import { decodeServiceTransfer, encodeServiceTransfer, SERVICE_TRANSFER_HEAD_MAX, serviceTransferRequestHeadSchema } from '@openchamber/sdk/schemas';
import { isString } from './input-guards.js';
import { GuestServiceError, proxyGuestServiceBytes } from './service.js';
import { readGuestUploadBody } from './upload.js';
import type { InstalledGuest } from './catalog.js';
import type * as API from '../../../contracts/lib/guests/service-transfer-routes.js';

const upstreamErrors = new Set(['SERVICE_FAILED', 'REQUEST_FAILED', 'RESPONSE_TOO_LARGE']);
export const sendServiceRequestFailure: typeof API.sendServiceRequestFailure = (res, { code, message }) =>
  res.status(upstreamErrors.has(code) ? 502 : 400).json({ error: code, message });
export const withRequesterLocale: typeof API.withRequesterLocale = ({ query: { locale } }, headers) =>
  isString(locale) ? { ...headers, [OPENCHAMBER_LOCALE_HEADER]: locale } : headers;
export const registerGuestServiceTransferRoute: typeof API.registerGuestServiceTransferRoute = (app, options) => {
  app.post('/api/guests/:id/service/transfer', async (req, res) => {
    try {
      const guest: InstalledGuest | null = await options.loadGuest(req.params.id);
      if (!guest?.service) {
        req.resume();
        return res.status(404).json({ error: 'not-found' });
      }
      const input = await readGuestUploadBody(req, SERVICE_TRANSFER_HEAD_MAX + GUEST_SERVICE_BYTES_MAX + 4);
      if (!input.ok) return res.status(input.status).json({ error: input.error });
      const frame = decodeServiceTransfer(input.buffer);
      const head = frame && serviceTransferRequestHeadSchema.safeParse(frame.head).data;
      if (!frame || !head || frame.bytes.byteLength > (head.bytes ? GUEST_SERVICE_BYTES_MAX : 0)) {
        return res.status(400).json({ error: 'invalid-request' });
      }
      const cancel = new AbortController();
      res.on('close', () => { if (!res.writableEnded) cancel.abort(); });
      const binary = head.responseType === 'bytes';
      const viewer = head.viewerId && options.surfaceViewerHeaders(guest.id, head.viewerId);
      const result = await proxyGuestServiceBytes({
        guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
        granted: guest.capabilityGrants, persistPath: options.persistPath,
        idleStopMs: guest.service.keepRunning ? undefined : options.panelIdleStopMs,
        method: head.method, path: head.path, query: head.query, body: head.bytes ? frame.bytes : head.body,
        accept: binary ? '*/*' : 'application/json', timeoutMs: GUEST_SERVICE_BYTES_TIMEOUT_MS,
        signal: cancel.signal, responseMax: binary ? GUEST_SERVICE_BYTES_MAX : GUEST_REQUEST_RESPONSE_MAX,
        headers: withRequesterLocale(req, viewer || undefined),
      });
      res.status(200).type('application/octet-stream');
      for (const chunk of encodeServiceTransfer({ status: result.status })) res.write(chunk);
      return res.end(result.bytes);
    } catch (error) {
      if (res.destroyed) return undefined;
      if (error instanceof GuestServiceError) return sendServiceRequestFailure(res, error);
      console.error('Failed to proxy guest service transfer:', error);
      return res.status(500).json({ error: 'Failed to proxy guest service request' });
    }
  });
};
