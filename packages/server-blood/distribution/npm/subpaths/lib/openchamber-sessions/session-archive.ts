import { mapLimited } from '../shared/map-limited.js';
import express from 'express';
import { z } from 'zod';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError, asControlError } from '../openchamber-control/error.js';
import { createArchivedSessionShellStop } from './archived-session-shells.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';

const CONCURRENCY = 6;
import { binding } from '../../native.js';
import { hasProperties } from '../shared/guards.js';
import { isSessionNotFound } from './session-metadata-store.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/session-archive.js';
export type * from '../../../contracts/lib/openchamber-sessions/session-archive.js';
type Archive = ReturnType<typeof API.createSessionArchive>;
const batch = binding<{
  (ids: string[], held: boolean[], at: number): Awaited<ReturnType<Archive['archive']>>;
  (ids: string[], held: boolean[], at: null): Awaited<ReturnType<Archive['unarchive']>>;
}>('sessionRuntime.archiveBatch');
const keep = binding<(at: number | null | undefined, cutoff: number) => 'kept' | 'missing' | null>('sessionRuntime.archiveDeletion');
const state = binding<(at: number | null | undefined) => 'active' | 'archived'>('sessionRuntime.archiveState');
const createLimiter = (limit: number) => {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async <Result>(work: () => Promise<Result>): Promise<Result> => {
    if (running < limit) running += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
};
export const createOpenCodeSessionArchive: typeof API.createOpenCodeSessionArchive = ({ clientFor }) => {
  const archivedShells = createArchivedSessionShellStop(clientFor);
  return {
    setArchived: (sessionID, archived) => clientFor().session.update({ sessionID, archived }),
    stopShells: (sessionID) => { void archivedShells.stop(sessionID); },
    remove: async (sessionID, directory) => {
      try {
        await clientFor(directory).session.remove({ sessionID });
        return 'removed';
      } catch (error) {
        if (isSessionNotFound(error)) return 'missing';
        throw error;
      }
    },
    readArchivedAt: async (sessionID, { signal } = {}) => {
      try {
        const session = await clientFor().session.get({ sessionID }, { signal });
        return session.time?.archived ?? null;
      } catch (error) {
        if (isSessionNotFound(error)) return undefined;
        throw error;
      }
    },
  };
};
export const createSessionArchive: typeof API.createSessionArchive = ({ store, openCode, announce }) => {
  const runForSession = createKeyedSerializer();

  const pushToOpenCode = async (id: string, archived: boolean) => {
    try {
      await openCode.setArchived(id, archived);
      return 'opencode';
    } catch (error) {
      if (isSessionNotFound(error)) return 'unknown-session';
      console.warn(`[openchamber-sessions] could not ${archived ? 'archive' : 'unarchive'} ${id}:`, (hasProperties(error) ? error.message : undefined) ?? error);
      return 'failed';
    }
  };

  const apply = async (id: string, archivedAt: number | null) => {
    if (await pushToOpenCode(id, archivedAt !== null) !== 'opencode') return false;
    if (archivedAt !== null) openCode.stopShells(id);
    const hadEntry = (await store.entry(id)) !== undefined;
    const { failedIds } = await store.forget([id]);
    if (failedIds.length > 0) return false;
    if (hadEntry) announce?.(id, archivedAt);
    return true;
  };

  const applyBatch = async (ids: string[], archivedAt: number | null) => {
    const limit = createLimiter(CONCURRENCY);
    const held = await Promise.all(Array.from(ids, (id) => runForSession(id, () => limit(() => apply(id, archivedAt)))));
    return held;
  };
  const archivedAt = async (sessionID: string) => {
    const entry = await store.entry(sessionID);
    if (entry !== undefined) return entry;
    try {
      return (await openCode.readArchivedAt(sessionID)) ?? null;
    } catch (error) {
      console.warn(`[openchamber-sessions] could not read the archive state of ${sessionID}:`, (hasProperties(error) ? error.message : undefined) ?? error);
      return null;
    }
  };

  const archiveState = async (sessionID: string, { signal }: API.ArchiveReadOptions = {}) => {
    try {
      const entry = await store.entry(sessionID);
      const at = entry !== undefined ? entry : await openCode.readArchivedAt(sessionID, { signal });
      return state(at);
    } catch {
      return 'unknown';
    }
  };

  const unarchiveIf = (id: string, mayRestore: () => Promise<boolean>) => runForSession(id, async () => {
    if (!await mayRestore()) return 'refused';
    try {
      return await apply(id, null) ? 'restored' : 'failed';
    } catch (error) {
      console.warn(`[openchamber-sessions] could not unarchive ${id}:`, (hasProperties(error) ? error.message : undefined) ?? error);
      return 'failed';
    }
  });

  const deleteIfArchivedBefore = (id: string, cutoff: number, directory: string | undefined) => runForSession(id, async () => {
    const overlay = await store.getAll({ requireComplete: true });
    const entry = Object.hasOwn(overlay, id) ? overlay[id] : undefined;
    const at = entry !== undefined ? entry : await openCode.readArchivedAt(id);
    const outcome = keep(at, cutoff);
    if (outcome) return outcome;
    const removed = await openCode.remove(id, directory);
    if (removed === 'removed' && entry !== undefined) await store.forget([id]);
    return removed === 'removed' ? 'deleted' : 'missing';
  });

  const migrateEntry = (id: string) => runForSession(id, async () => {
    const entry = await store.entry(id);
    if (entry === undefined) return;
    if (await pushToOpenCode(id, entry !== null) === 'failed') return;
    await store.forget([id]);
  });

  const migrateLegacy = async () => {
    const pending = Object.keys(await store.getAll());
    if (pending.length === 0) return 0;
    await mapLimited(pending, CONCURRENCY, async (id) => { if (id !== undefined) await migrateEntry(id); });
    return Object.keys(await store.getAll()).length;
  };
  return {
    archive: async (ids, stamp) => batch(ids, await applyBatch(ids, stamp), stamp),
    unarchive: async ids => batch(ids, await applyBatch(ids, null), null),
    unarchiveIf, archivedAt, deleteIfArchivedBefore, runForSession,
    isArchived: async id => typeof await archivedAt(id) === 'number',
    archiveState, migrateLegacy,
  };
};
const archivedDeleteRequest = z.object({ archivedBefore: z.number().int().positive(), directory: z.string().optional() });
export const registerArchivedSessionDeleteRoute: typeof API.registerArchivedSessionDeleteRoute = (app, deleteIfArchivedBefore, sendError) => {
  app.post('/api/openchamber/sessions/:sessionId/delete-if-archived', express.json({ limit: '16kb' }), async (req, res) => {
    try {
      const id = asNonEmptyString(req.params.sessionId);
      const request = archivedDeleteRequest.safeParse(req.body);
      if (!id) throw new OpenChamberControlError('a session id is required', 400);
      if (!request.success) throw new OpenChamberControlError('archivedBefore must be a positive integer timestamp', 400);
      const { archivedBefore, directory } = request.data;
      return res.json({ outcome: await deleteIfArchivedBefore(id, archivedBefore, asNonEmptyString(directory) || undefined) });
    } catch (error) {
      console.error('[OpenChamberSessions] failed to delete an archived session:', error);
      return sendError(res, asControlError(error, 'Failed to delete the archived session'), 'Failed to delete the archived session');
    }
  });
};
