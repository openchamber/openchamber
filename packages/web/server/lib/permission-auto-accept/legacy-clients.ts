import express from 'express';
import { z } from 'zod';
import { allowedPermissionMode, readEnterprisePolicy } from '../enterprise-mode.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { GlobalMessageStreamHub, GlobalStreamEvent } from '../event-stream/global-hub.js';
import type { SessionIndex } from '../session-index/index.js';
import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { PermissionMode } from './modes.js';

type Modes = Record<string, PermissionMode>;

interface ModesSnapshot {
  sessions: Record<string, boolean>;
  modes: Modes;
  revision?: number;
}

export type LegacyPermissionEvent =
  | { type: 'openchamber:permission-auto-accept.updated'; properties: ModesSnapshot }
  | {
    type: 'openchamber:permission-auto-accept.left-for-user';
    properties: { permissionId: string; sessionId: string; directory: string | null };
  };

export interface LegacyPermissionClientsOptions {
  setSessionMode: (sessionId: string, mode: JsonValue | undefined, directory?: string) => Promise<PermissionMode>;
  sessionIndex: Pick<SessionIndex, 'whenSettled' | 'entries' | 'touch'>;
  storedModes: () => Promise<ReadonlyMap<string, PermissionMode>>;
  globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeEvent'>;
  broadcast: (event: LegacyPermissionEvent) => void;
  announceRetryMs?: number;
  allowedModes?: () => readonly PermissionMode[] | null;
}

const MODE_EVENTS = new Set(['session.created', 'session.forked', 'session.metadata.updated', 'session.deleted']);

const wireEventSchema = z.object({
  type: z.string(),
  data: z.object({
    id: z.string().min(1).optional().catch(undefined),
    sessionID: z.string().min(1).optional().catch(undefined),
  }),
});

const bodySchema = z.object({
  mode: z.json().optional(),
  enabled: z.json().optional(),
  directory: z.string().optional().catch(undefined),
}).catch({});

export function createLegacyPermissionClients({ setSessionMode, sessionIndex, storedModes, globalEventHub, broadcast, announceRetryMs = 5_000, allowedModes = () => readEnterprisePolicy().permissionModes }: LegacyPermissionClientsOptions) {
  let seen = false;
  let revision = 0;
  let announced = '';
  let announceRetry: ReturnType<typeof setTimeout> | null = null;

  const onOffOf = (modes: Modes) => {
    const sessions: ModesSnapshot['sessions'] = {};
    for (const [sessionId, mode] of Object.entries(modes)) sessions[sessionId] = mode !== 'ask';
    return sessions;
  };

  const snapshotOf = (modes: Modes): ModesSnapshot => {
    revision = Math.max(Date.now(), revision + 1);
    return { sessions: onOffOf(modes), modes, revision };
  };

  const readModes = async (): Promise<Modes | null> => {
    if (!(await sessionIndex.whenSettled())) return null;
    const modes: Modes = {};
    const allowed = allowedModes();
    const stored = await storedModes();
    for (const entry of sessionIndex.entries()) {
      const mode = entry.permissionMode ?? stored.get(entry.id);
      if (mode) modes[entry.id] = allowedPermissionMode(mode, allowed);
    }
    return modes;
  };

  const announce = async () => {
    const modes = await readModes();
    if (!modes) {
      announceRetry ??= setTimeout(() => {
        announceRetry = null;
        void announce();
      }, announceRetryMs).unref();
      return;
    }
    const key = JSON.stringify(modes);
    if (key === announced) return;
    announced = key;
    broadcast({ type: 'openchamber:permission-auto-accept.updated', properties: snapshotOf(modes) });
  };

  const observe = (event: GlobalStreamEvent) => {
    if (!seen || event.spaceId) return;
    const parsed = wireEventSchema.safeParse(event.payload);
    if (!parsed.success) return;
    const { type, data } = parsed.data;
    if (type === 'permission.asked' && data.id && data.sessionID) {
      broadcast({
        type: 'openchamber:permission-auto-accept.left-for-user',
        properties: { permissionId: data.id, sessionId: data.sessionID, directory: event.directory === 'global' ? null : event.directory },
      });
      return;
    }
    if (!MODE_EVENTS.has(type) || !data.sessionID) return;
    sessionIndex.touch(data.sessionID);
    void announce();
  };

  return {
    start: () => {
      const unsubscribe = globalEventHub.subscribeEvent(observe);
      return () => {
        unsubscribe();
        if (announceRetry) clearTimeout(announceRetry);
        announceRetry = null;
      };
    },
    registerRoutes(app: Application) {
      app.get('/api/permission-auto-accept', async (_req, res) => {
        seen = true;
        const modes = await readModes();
        if (!modes) {
          res.status(503).json({ error: 'The session list could not be read' });
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.json(snapshotOf(modes));
      });

      app.put('/api/permission-auto-accept/sessions/:sessionId', express.json({ limit: '16kb' }), async (req, res) => {
        seen = true;
        const body = bodySchema.parse(req.body ?? {});
        const sessionId = req.params.sessionId ?? '';
        try {
          const mode = allowedPermissionMode(await setSessionMode(sessionId, body.mode ?? body.enabled, body.directory), allowedModes());
          sessionIndex.touch(sessionId);
          const modes = await readModes();
          if (modes) {
            res.json(snapshotOf({ ...modes, [sessionId]: mode }));
            return;
          }
          void announce();
          res.json({ sessions: onOffOf({ [sessionId]: mode }), modes: { [sessionId]: mode } });
        } catch (error) {
          const status = error instanceof TypeError ? 400 : isSessionNotFound(error) ? 404 : 500;
          res.status(status).json({ error: error instanceof Error ? error.message : 'Failed to save the permission mode' });
        }
      });
    },
  };
}
