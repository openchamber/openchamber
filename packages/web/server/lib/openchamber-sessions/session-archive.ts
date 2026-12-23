import express from 'express';
import { z } from 'zod';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError, asControlError } from '../openchamber-control/error.js';
import type { Application, Response } from '../shared/http-contracts.js';
import { hasMessage, hasTag } from './contracts.js';
import type { createArchiveStore } from './archive-store.js';
import type { SessionClient } from './opencode-client-contract.js';
import { createArchivedSessionShellStop } from './archived-session-shells.js';

const CONCURRENCY = 6;

const isArchiveTimestamp = (value: unknown): value is number => typeof value === 'number';

const mapLimited = async <Item, Result>(items: Item[], limit: number, work: (item: Item) => Promise<Result>) => {
  const results = new Array<Result>(items.length);
  const values = items.values();
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = values.next();
      if (item.done) return;
      results[index] = await work(item.value);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
};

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

export interface ArchiveReadOptions {
  signal?: AbortSignal | undefined;
}

export interface OpenCodeSessionArchive {
  setArchived: (sessionID: string, archived: boolean) => Promise<void>;
  readArchivedAt: (sessionID: string, options?: ArchiveReadOptions) => Promise<number | null | undefined>;
  remove: (sessionID: string, directory: string | undefined) => Promise<'removed' | 'missing'>;
  stopShells: (sessionID: string) => void;
}

export const createOpenCodeSessionArchive = ({ clientFor }: { clientFor: (directory?: string) => SessionClient }): OpenCodeSessionArchive => {
  const archivedShells = createArchivedSessionShellStop(clientFor);
  return {
    setArchived: (sessionID, archived) => clientFor().session.update({ sessionID, archived }),
    stopShells: (sessionID) => { void archivedShells.stop(sessionID); },
    remove: async (sessionID, directory) => {
      try {
        await clientFor(directory).session.remove({ sessionID });
        return 'removed';
      } catch (error) {
        if (hasTag(error) && error._tag === 'SessionNotFoundError') return 'missing';
        throw error;
      }
    },
    readArchivedAt: async (sessionID, { signal } = {}) => {
      try {
        const session = await clientFor().session.get({ sessionID }, { signal });
        return session.time?.archived ?? null;
      } catch (error) {
        if (hasTag(error) && error._tag === 'SessionNotFoundError') return undefined;
        throw error;
      }
    },
  };
};

interface SessionArchiveOptions {
  store: ReturnType<typeof createArchiveStore>;
  openCode: OpenCodeSessionArchive;
  announce?: (sessionID: string, archivedAt: number | null) => void;
}

export const createSessionArchive = ({ store, openCode, announce = () => {} }: SessionArchiveOptions) => {
  const sessionChains = new Map<string, Promise<void>>();
  const runForSession = <Result>(id: string, work: () => Promise<Result>) => {
    const previous = sessionChains.get(id) ?? Promise.resolve();
    const next = previous.then(work, work);
    const settled = next.then(() => undefined, () => undefined);
    sessionChains.set(id, settled);
    void settled.then(() => {
      if (sessionChains.get(id) === settled) sessionChains.delete(id);
    });
    return next;
  };

  const pushToOpenCode = async (id: string, archived: boolean) => {
    try {
      await openCode.setArchived(id, archived);
      return 'opencode';
    } catch (error) {
      if (hasTag(error) && error._tag === 'SessionNotFoundError') return 'unknown-session';
      console.warn(`[openchamber-sessions] could not ${archived ? 'archive' : 'unarchive'} ${id}:`, (hasMessage(error) ? error.message : undefined) ?? error);
      return 'failed';
    }
  };

  const apply = async (id: string, archivedAt: number | null) => {
    if (await pushToOpenCode(id, archivedAt !== null) !== 'opencode') return false;
    if (archivedAt !== null) openCode.stopShells(id);
    const hadEntry = (await store.entry(id)) !== undefined;
    const { failedIds } = await store.forget([id]);
    if (failedIds.length > 0) return false;
    if (hadEntry) announce(id, archivedAt);
    return true;
  };

  const applyBatch = async (ids: string[], archivedAt: number | null) => {
    const limit = createLimiter(CONCURRENCY);
    const held = await Promise.all(Array.from(ids, (id) => runForSession(id, () => limit(() => apply(id, archivedAt)))));
    return {
      applied: ids.filter((_, index) => held[index]),
      failedIds: ids.filter((_, index) => !held[index]),
    };
  };

  const archivedAt = async (sessionID: string) => {
    const entry = await store.entry(sessionID);
    if (entry !== undefined) return entry;
    try {
      return (await openCode.readArchivedAt(sessionID)) ?? null;
    } catch (error) {
      console.warn(`[openchamber-sessions] could not read the archive state of ${sessionID}:`, (hasMessage(error) ? error.message : undefined) ?? error);
      return null;
    }
  };

  const archiveState = async (sessionID: string, { signal }: ArchiveReadOptions = {}) => {
    try {
      const entry = await store.entry(sessionID);
      const at = entry !== undefined ? entry : await openCode.readArchivedAt(sessionID, { signal });
      return Number.isFinite(at) ? 'archived' : 'active';
    } catch {
      return 'unknown';
    }
  };

  const unarchiveIf = (id: string, mayRestore: () => Promise<boolean>) => runForSession(id, async () => {
    if (!await mayRestore()) return 'refused';
    try {
      return await apply(id, null) ? 'restored' : 'failed';
    } catch (error) {
      console.warn(`[openchamber-sessions] could not unarchive ${id}:`, (hasMessage(error) ? error.message : undefined) ?? error);
      return 'failed';
    }
  });

  const deleteIfArchivedBefore = (id: string, cutoff: number, directory: string | undefined) => runForSession(id, async () => {
    const overlay = await store.getAll({ requireComplete: true });
    const entry = Object.hasOwn(overlay, id) ? overlay[id] : undefined;
    const at = entry !== undefined ? entry : await openCode.readArchivedAt(id);
    if (at === undefined) return 'missing';
    if (!isArchiveTimestamp(at) || at >= cutoff) return 'kept';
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
    await mapLimited(pending, CONCURRENCY, migrateEntry);
    return Object.keys(await store.getAll()).length;
  };

  return {
    archive: async (ids: string[], stamp: number) => {
      const { applied, failedIds } = await applyBatch(ids, stamp);
      return { archived: applied.map((id) => ({ id, archivedAt: stamp })), failedIds };
    },
    unarchive: async (ids: string[]) => {
      const { applied, failedIds } = await applyBatch(ids, null);
      return { restored: applied.map((id) => ({ id, archivedAt: null })), failedIds };
    },
    unarchiveIf,
    archivedAt,
    deleteIfArchivedBefore,
    runForSession,
    isArchived: async (sessionID: string) => isArchiveTimestamp(await archivedAt(sessionID)),
    archiveState,
    migrateLegacy,
  };
};

type DeleteIfArchivedBefore = (sessionID: string, cutoff: number, directory: string | undefined) => Promise<'deleted' | 'kept' | 'missing'>;

const archivedDeleteRequest = z.object({ archivedBefore: z.number().int().positive(), directory: z.string().optional() });

export function registerArchivedSessionDeleteRoute(
  app: Application,
  deleteIfArchivedBefore: DeleteIfArchivedBefore,
  sendError: (res: Response, error: OpenChamberControlError, fallback: string) => Response,
) {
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
}
