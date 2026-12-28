
import type { JsonValue, Metadata } from "@/lib/opencode/model"
import { z } from 'zod';

import { toStoredLinkedIssue, type LinkedGuestIssue, type LinkedIssue } from '@/lib/linkedIssues';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { isHarnessSessionId } from '@/lib/harness/adapt';
import { HarnessClientError } from '@/lib/harness/client';
import { archiveHarnessSessionForOpenCode, deleteHarnessSessionForOpenCode } from '@/lib/harness/opencode-facade';

const archiveResponseSchema = z.object({
  archived: z.array(z.object({ id: z.string().min(1), archivedAt: z.number() })),
  failedIds: z.array(z.string().min(1)),
});

export type SessionArchiveStamp = { id: string; archivedAt: number };

export type SessionArchiveBatchResult =
  | { outcome: 'archived'; archived: SessionArchiveStamp[]; failedIds: string[] }
  | { outcome: 'unavailable'; reason: string };

const archiveHarnessIds = async (ids: readonly string[], archivedAt: number): Promise<SessionArchiveBatchResult> => {
  const archived: SessionArchiveStamp[] = [];
  const failedIds: string[] = [];
  for (const id of ids) {
    try {
      const session = await archiveHarnessSessionForOpenCode(id, true);
      archived.push({ id, archivedAt: session.time.archived ?? archivedAt });
    } catch {
      failedIds.push(id);
    }
  }
  return { outcome: 'archived', archived, failedIds };
};

export async function requestSessionArchiveBatch(
  directory: string,
  ids: string[],
  archivedAt: number,
): Promise<SessionArchiveBatchResult> {
  const harnessIds = ids.filter((id) => isHarnessSessionId(id));
  const regularIds = ids.filter((id) => !isHarnessSessionId(id));
  const harnessResult = await archiveHarnessIds(harnessIds, archivedAt);
  if (regularIds.length === 0) return harnessResult;

  let response: Response;
  try {
    response = await runtimeFetch('/api/openchamber/sessions/archive', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory, ids: regularIds, archivedAt }),
      directory,
    });
  } catch (error) {
    if (harnessIds.length > 0) {
      return {
        outcome: 'archived',
        archived: harnessResult.outcome === 'archived' ? harnessResult.archived : [],
        failedIds: [...(harnessResult.outcome === 'archived' ? harnessResult.failedIds : harnessIds), ...regularIds],
      };
    }
    return { outcome: 'unavailable', reason: error instanceof Error ? error.message : 'archive request failed' };
  }

  if (!response.ok) {
    if (harnessIds.length > 0) {
      return {
        outcome: 'archived',
        archived: harnessResult.outcome === 'archived' ? harnessResult.archived : [],
        failedIds: [...(harnessResult.outcome === 'archived' ? harnessResult.failedIds : harnessIds), ...regularIds],
      };
    }
    return { outcome: 'unavailable', reason: `archive request failed with ${response.status}` };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (harnessIds.length > 0) {
      return {
        outcome: 'archived',
        archived: harnessResult.outcome === 'archived' ? harnessResult.archived : [],
        failedIds: [...(harnessResult.outcome === 'archived' ? harnessResult.failedIds : harnessIds), ...regularIds],
      };
    }
    return { outcome: 'unavailable', reason: error instanceof Error ? error.message : 'archive response was not JSON' };
  }

  const parsed = archiveResponseSchema.safeParse(body);
  if (!parsed.success) {
    if (harnessIds.length > 0) {
      return {
        outcome: 'archived',
        archived: harnessResult.outcome === 'archived' ? harnessResult.archived : [],
        failedIds: [...(harnessResult.outcome === 'archived' ? harnessResult.failedIds : harnessIds), ...regularIds],
      };
    }
    return { outcome: 'unavailable', reason: `malformed archive response: ${parsed.error.issues[0]?.message ?? 'unknown shape'}` };
  }

  return {
    outcome: 'archived',
    archived: [...(harnessResult.outcome === 'archived' ? harnessResult.archived : []), ...parsed.data.archived],
    failedIds: [...(harnessResult.outcome === 'archived' ? harnessResult.failedIds : []), ...parsed.data.failedIds],
  };
}

const archivedDeleteResponseSchema = z.object({ outcome: z.enum(['deleted', 'kept', 'missing']) });

export async function requestArchivedSessionDelete(
  sessionId: string,
  archivedBefore: number,
  directory: string | undefined,
): Promise<'deleted' | 'kept' | 'missing' | 'unsupported'> {
  if (isHarnessSessionId(sessionId)) {
    try {
      await deleteHarnessSessionForOpenCode(sessionId);
      return 'deleted';
    } catch (error) {
      if (error instanceof HarnessClientError && error.status === 404) return 'missing';
      throw error;
    }
  }
  const response = await runtimeFetch(`/api/openchamber/sessions/${encodeURIComponent(sessionId)}/delete-if-archived`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ archivedBefore, directory }),
    directory,
  });
  if (response.status === 404) return 'unsupported';
  if (!response.ok) throw new Error(`archived session delete failed with ${response.status}`);
  return archivedDeleteResponseSchema.parse(await response.json()).outcome;
}

const unarchiveResponseSchema = z.object({
  restored: z.array(z.object({ id: z.string().min(1), archivedAt: z.null() })),
  failedIds: z.array(z.string().min(1)),
});

export type SessionUnarchiveBatchResult =
  | { outcome: 'restored'; restored: string[]; failedIds: string[] }
  | { outcome: 'unavailable'; reason: string };

const mergeUnarchiveResults = (
  harnessIds: readonly string[],
  harnessRestored: readonly string[],
  harnessFailed: readonly string[],
  regularIds: readonly string[],
  regularResult: SessionUnarchiveBatchResult,
): SessionUnarchiveBatchResult => {
  if (regularResult.outcome !== 'restored') {
    if (harnessIds.length === 0) return regularResult;
    return {
      outcome: 'restored',
      restored: [...harnessRestored],
      failedIds: [...harnessFailed, ...regularIds],
    };
  }
  return {
    outcome: 'restored',
    restored: [...harnessRestored, ...regularResult.restored],
    failedIds: [...harnessFailed, ...regularResult.failedIds],
  };
};

export async function requestSessionUnarchiveBatch(ids: string[], directory?: string | null): Promise<SessionUnarchiveBatchResult> {
  const harnessIds = ids.filter((id) => isHarnessSessionId(id));
  const regularIds = ids.filter((id) => !isHarnessSessionId(id));
  const harnessRestored: string[] = [];
  const harnessFailed: string[] = [];
  for (const id of harnessIds) {
    try {
      await archiveHarnessSessionForOpenCode(id, false);
      harnessRestored.push(id);
    } catch {
      harnessFailed.push(id);
    }
  }
  if (regularIds.length === 0) {
    return { outcome: 'restored', restored: harnessRestored, failedIds: harnessFailed };
  }

  let response: Response;
  try {
    response = await runtimeFetch('/api/openchamber/sessions/unarchive', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: regularIds }),
      directory,
    });
  } catch (error) {
    return mergeUnarchiveResults(harnessIds, harnessRestored, harnessFailed, regularIds, {
      outcome: 'unavailable',
      reason: error instanceof Error ? error.message : 'unarchive request failed',
    });
  }

  if (!response.ok) {
    return mergeUnarchiveResults(harnessIds, harnessRestored, harnessFailed, regularIds, {
      outcome: 'unavailable',
      reason: `unarchive request failed with ${response.status}`,
    });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    return mergeUnarchiveResults(harnessIds, harnessRestored, harnessFailed, regularIds, {
      outcome: 'unavailable',
      reason: error instanceof Error ? error.message : 'unarchive response was not JSON',
    });
  }

  const parsed = unarchiveResponseSchema.safeParse(body);
  if (!parsed.success) {
    return mergeUnarchiveResults(harnessIds, harnessRestored, harnessFailed, regularIds, {
      outcome: 'unavailable',
      reason: `malformed unarchive response: ${parsed.error.issues[0]?.message ?? 'unknown shape'}`,
    });
  }

  return mergeUnarchiveResults(harnessIds, harnessRestored, harnessFailed, regularIds, {
    outcome: 'restored',
    restored: parsed.data.restored.map((entry) => entry.id),
    failedIds: parsed.data.failedIds,
  });
}

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]),
);

const metadataResponseSchema = z.object({
  metadata: z.record(z.string(), jsonValueSchema),
  viewMetadata: z.record(z.string(), jsonValueSchema).optional(),
  conflict: z.boolean().optional(),
});

export async function requestRawSessionMetadata(sessionID: string, directory: string): Promise<Metadata> {
  const response = await runtimeFetch(`/api/openchamber/sessions/${encodeURIComponent(sessionID)}/metadata`, { directory });
  if (!response.ok) throw new Error(`metadata request failed with ${response.status}`);
  return metadataResponseSchema.parse(await response.json()).metadata;
}

export type SessionMetadataUpdateResult =
  | { outcome: 'updated'; metadata: Metadata }
  | { outcome: 'conflict'; metadata: Metadata; reason: string }
  | { outcome: 'unavailable'; reason: string; status?: number };

// external: https://www.rfc-editor.org/rfc/rfc7386 The host merges metadata objects recursively and deletes keys assigned null.
export async function requestSessionMetadataUpdate(
  sessionID: string,
  patch: Metadata,
  directory?: string | null,
  expected?: Metadata,
): Promise<SessionMetadataUpdateResult> {
  let response: Response;
  try {
    const suffix = expected === undefined ? 'metadata' : 'metadata/compare-and-set';
    response = await runtimeFetch(`/api/openchamber/sessions/${encodeURIComponent(sessionID)}/${suffix}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ patch, expected }),
      directory,
    });
  } catch (error) {
    return { outcome: 'unavailable', reason: error instanceof Error ? error.message : 'metadata request failed' };
  }

  if (!response.ok) {
    return { outcome: 'unavailable', reason: `metadata request failed with ${response.status}`, status: response.status };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    return { outcome: 'unavailable', reason: error instanceof Error ? error.message : 'metadata response was not JSON' };
  }

  const parsed = metadataResponseSchema.safeParse(body);
  if (!parsed.success) {
    return { outcome: 'unavailable', reason: `malformed metadata response: ${parsed.error.issues[0]?.message ?? 'unknown shape'}` };
  }

  if (expected !== undefined && parsed.data.conflict === undefined) {
    return { outcome: 'unavailable', reason: 'server did not confirm conditional metadata update' };
  }
  if (parsed.data.conflict) return { outcome: 'conflict', metadata: parsed.data.metadata, reason: 'metadata changed' };
  return { outcome: 'updated', metadata: parsed.data.viewMetadata ?? parsed.data.metadata };
}

export type SessionLinksUpdateResult =
  | { outcome: 'updated'; metadata: Metadata }
  | { outcome: 'unavailable'; reason: string; status?: number };

type ManualLinksOperation = { entries: ReturnType<typeof toStoredLinkedIssue>[]; linked: boolean };
export type ExtensionLinksOperation = {
  extension: { id: string; storageId: string; frameDirectory?: string };
  directory?: string;
} & ({ operation: 'link'; entry: LinkedGuestIssue } | { operation: 'unlink'; url: string });

export function requestSessionLinksUpdate(
  sessionID: string,
  entries: readonly LinkedIssue[],
  linked: boolean,
  directory?: string | null,
): Promise<SessionLinksUpdateResult> {
  return sendSessionLinksUpdate(sessionID, { entries: entries.map(toStoredLinkedIssue), linked }, directory);
}

export function requestExtensionSessionLinksUpdate(
  sessionID: string,
  body: ExtensionLinksOperation,
  directory: string,
): Promise<SessionLinksUpdateResult> {
  const fieldsForServersWithoutExtensionLinks: Partial<ManualLinksOperation> = body.operation === 'link' && body.extension.frameDirectory === undefined
    ? { entries: [toStoredLinkedIssue(body.entry)], linked: true }
    : {};
  return sendSessionLinksUpdate(sessionID, { ...body, ...fieldsForServersWithoutExtensionLinks }, directory);
}

async function sendSessionLinksUpdate(
  sessionID: string,
  body: ManualLinksOperation | ExtensionLinksOperation,
  directory?: string | null,
): Promise<SessionLinksUpdateResult> {
  let response: Response;
  try {
    response = await runtimeFetch(`/api/openchamber/sessions/${encodeURIComponent(sessionID)}/links`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      directory,
    });
  } catch (error) {
    return { outcome: 'unavailable', reason: error instanceof Error ? error.message : 'links request failed' };
  }

  if (!response.ok) {
    return { outcome: 'unavailable', reason: `links request failed with ${response.status}`, status: response.status };
  }

  let received: unknown;
  try {
    received = await response.json();
  } catch (error) {
    return { outcome: 'unavailable', reason: error instanceof Error ? error.message : 'links response was not JSON' };
  }

  const parsed = metadataResponseSchema.safeParse(received);
  if (!parsed.success) {
    return { outcome: 'unavailable', reason: `malformed links response: ${parsed.error.issues[0]?.message ?? 'unknown shape'}` };
  }

  return { outcome: 'updated', metadata: parsed.data.viewMetadata ?? parsed.data.metadata };
}
