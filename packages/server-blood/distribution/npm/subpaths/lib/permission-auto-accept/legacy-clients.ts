import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isString } from '../shared/guards.js';
import { allowedPermissionMode, readEnterprisePolicy } from '../enterprise-mode.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { PermissionMode } from './modes.js';
import type { createLegacyPermissionClients as Create, LegacyPermissionClientsOptions as Options } from '../../../contracts/lib/permission-auto-accept/legacy-clients.js';

type Modes = Record<string, PermissionMode>;
type Entry = ReturnType<Options['sessionIndex']['entries']> extends Iterable<infer T> ? T : never;
const id = z.string().min(1).optional().catch(undefined);
const event = z.object({ type: z.string(), data: z.object({ id, sessionID: id }) });
const incoming = z.object({ mode: z.json().optional(), enabled: z.json().optional(), directory: z.string().optional().catch(undefined) }).catch({});
const collect = binding<(entries: Entry[], stored: ReadonlyMap<string, PermissionMode>, limit: typeof allowedPermissionMode,
  allowed: readonly PermissionMode[] | null) => Modes>('account.permissionModes');
const snapshot = binding<(modes: Modes, revision: number | undefined) => {
  modes: Modes; sessions: Record<string, boolean>; revision?: number;
}>('account.permissionSnapshot');
const observe = binding<(type: string, data: z.infer<typeof event>['data'], directory: string) =>
  string | null | { sessionId: string; permissionId: string; directory: string | null }>('account.permissionObserve');

export const createLegacyPermissionClients: typeof Create = ({
  sessionIndex, globalEventHub, broadcast, storedModes, setSessionMode, announceRetryMs = 5000,
  allowedModes = () => readEnterprisePolicy().permissionModes,
}) => {
  let listening = false;
  let last = '';
  let revision = 0;
  let timer: NodeJS.Timeout | undefined;
  const next = (modes: Modes) => snapshot(modes, revision = Math.max(Date.now(), revision + 1));
  async function read() {
    if (!await sessionIndex.whenSettled()) return null;
    const allowed = allowedModes();
    const stored = await storedModes();
    return collect([...sessionIndex.entries()], stored, allowedPermissionMode, allowed);
  }
  async function publish() {
    const modes = await read();
    if (!modes) {
      timer ??= setTimeout(() => { timer = undefined; void publish(); }, announceRetryMs).unref();
      return;
    }
    const key = JSON.stringify(modes);
    if (key === last) return;
    last = key;
    broadcast({ type: 'openchamber:permission-auto-accept.updated', properties: next(modes) });
  }
  return {
    start() {
      const off = globalEventHub.subscribeEvent(message => {
        if (!listening || message.spaceId) return;
        const parsed = event.safeParse(message.payload).data;
        if (!parsed) return;
        const properties = observe(parsed.type, parsed.data, message.directory);
        if (isString(properties)) {
          sessionIndex.touch(properties);
          void publish();
        } else if (properties) broadcast({ type: 'openchamber:permission-auto-accept.left-for-user', properties });
      });
      return () => { off(); clearTimeout(timer); timer = undefined; };
    },
    registerRoutes(app) {
      const route = '/api/permission-auto-accept';
      app.get(route, async (_, res) => {
        listening = true;
        const modes = await read();
        if (!modes) { res.status(503).json({ error: 'The session list could not be read' }); return; }
        res.setHeader('Cache-Control', 'no-store');
        res.json(next(modes));
      });
      app.put(`${route}/sessions/:sessionId`, express.json({ limit: '16kb' }), async (req, res) => {
        listening = true;
        const session = req.params.sessionId ?? '';
        const { mode, enabled, directory } = incoming.parse(req.body ?? {});
        try {
          const value = allowedPermissionMode(await setSessionMode(session, mode ?? enabled, directory), allowedModes());
          sessionIndex.touch(session);
          const modes = await read();
          if (!modes) void publish();
          res.json(modes ? next({ ...modes, [session]: value }) : snapshot({ [session]: value }, undefined));
        } catch (error) {
          res.status(error instanceof TypeError ? 400 : isSessionNotFound(error) ? 404 : 500)
            .json({ error: error instanceof Error ? error.message : 'Failed to save the permission mode' });
        }
      });
    },
  };
};
