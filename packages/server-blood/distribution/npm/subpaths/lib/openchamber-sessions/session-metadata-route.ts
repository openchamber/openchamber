import express from 'express';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import { asControlError, OpenChamberControlError } from '../openchamber-control/error.js';
import { compareAndSetMetadata } from './session-metadata-store.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/session-metadata-route.js';

type Payload = Parameters<typeof API.setSessionMetadata>[1];
function target(session: string | undefined, payload: Payload) {
  const id = asNonEmptyString(session);
  if (!id) throw new OpenChamberControlError('a session id is required', 400);
  if (!isRecord(payload.patch)) throw new OpenChamberControlError('patch must be an object', 400);
  return { id, patch: payload.patch, directory: asNonEmptyString(payload.directory) ?? '' };
}
export const setSessionMetadata: typeof API.setSessionMetadata = async (session, payload, write) => {
  const { id, patch, directory } = target(session, payload);
  return { metadata: await write(id, patch, directory) };
};
export const compareAndSetSessionMetadata: typeof API.compareAndSetSessionMetadata = async (session, payload, update) => {
  const { id, patch, directory } = target(session, payload);
  if (!isRecord(payload.expected)) throw new OpenChamberControlError('expected must be an object', 400);
  return compareAndSetMetadata(payload.expected, patch, decide => update(id, decide, directory));
};
export const registerConditionalMetadataRoute: typeof API.registerConditionalMetadataRoute = (app, compare, sendError) => {
  app.post('/api/openchamber/sessions/:sessionId/metadata/compare-and-set', express.json({ limit: '1mb' }), async (req, res) => {
    try { return res.json(await compare(req.params.sessionId, isRecord(req.body) ? req.body : {})); }
    catch (error) {
      console.error('[OpenChamberSessions] failed to conditionally store session metadata:', error);
      const fallback = 'Failed to store session metadata';
      return sendError(res, asControlError(error, fallback), fallback);
    }
  });
};
