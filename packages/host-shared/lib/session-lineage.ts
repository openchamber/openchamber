import { z } from 'zod';
import { hasProperties } from './shared/object-guards.js';
import type { JsonValue } from './shared/json-values.js';

const DEFAULT_LIMIT = 5000;

interface SessionRecord {
  parentID?: unknown;
  metadata?: unknown;
}

interface SessionEvent {
  type?: unknown;
  properties?: unknown;
}

interface SessionMetadata {
  openchamber?: unknown;
}

export const OPERATOR_CHILD_KIND = 'operator-child';

const linkedSessionSchema = z.object({
  metadata: z.object({ openchamber: z.object({ kind: z.enum(['workflow-agent', OPERATOR_CHILD_KIND]), parentID: z.string().min(1) }) }),
});

const hasParentId = (record: unknown): record is { parentID: string } =>
  record != null && typeof record === 'object' && 'parentID' in record && typeof record.parentID === 'string';

const linkKind = (record: SessionRecord | readonly unknown[] | null | undefined) => {
  if (!hasProperties(record) || !hasProperties(record.metadata) || !hasProperties(record.metadata.openchamber)) return undefined;
  return record.metadata.openchamber.kind;
};

export const remoteOwnerSchema = z.object({ hub: z.string().min(1), hubLabel: z.string(), sessionId: z.string().min(1), chosenByAuto: z.literal(true).optional() });
export type RemoteOwner = z.infer<typeof remoteOwnerSchema>;
export type ChildOwner = { kind: 'local'; sessionId: string } | ({ kind: 'remote' } & RemoteOwner);

const operatorChildSchema = z.object({
  metadata: z.object({ openchamber: z.object({ kind: z.literal(OPERATOR_CHILD_KIND), parentID: z.string().min(1).optional().catch(undefined), remoteOwner: remoteOwnerSchema.optional().catch(undefined) }) }),
});

export const childOwnerOf = (record: SessionRecord | readonly unknown[] | null | undefined): ChildOwner | null => {
  if (linkKind(record) !== OPERATOR_CHILD_KIND) return null;
  const link = operatorChildSchema.safeParse(record).data?.metadata.openchamber;
  if (link?.remoteOwner) return { kind: 'remote', ...link.remoteOwner };
  return link?.parentID ? { kind: 'local', sessionId: link.parentID } : null;
};

export const sessionParentId = (record: SessionRecord | readonly unknown[] | null | undefined) => {
  if (hasParentId(record) && record.parentID) return record.parentID;
  const kind = linkKind(record);
  if (kind !== 'workflow-agent' && kind !== OPERATOR_CHILD_KIND) return null;
  if (childOwnerOf(record)?.kind === 'remote') return null;
  const link = linkedSessionSchema.safeParse(record);
  return link.success ? link.data.metadata.openchamber.parentID : null;
};

export const sessionOwnerId = (record: SessionRecord | readonly unknown[] | null | undefined) => (
  sessionParentId(record) ?? childOwnerOf(record)?.sessionId ?? null
);

const squadLinkSchema = z.object({ metadata: z.object({ openchamber: z.object({ poolId: z.string().min(1) }) }) });

export const isSquadSession = (record: SessionRecord | readonly unknown[] | null | undefined) => squadLinkSchema.safeParse(record).success;

const runLinkSchema = z.object({ metadata: z.object({ openchamber: z.object({ kind: z.literal('workflow-agent'), parentKind: z.literal('run') }) }) });

export const sessionWalkParentId = (record: SessionRecord | readonly unknown[] | null | undefined) => (
  runLinkSchema.safeParse(record).success ? null : sessionParentId(record)
);

const walkRecordSchema = z.object({
  id: z.string().min(1),
  parentID: z.string().min(1).nullish(),
  metadata: z.unknown().optional(),
});

export interface SessionWalkLink {
  id: string | null;
  viaWorkflowLink: boolean;
}

export const sessionWalkLink = (record: JsonValue | undefined, sessionId: string): SessionWalkLink | undefined => {
  const parsed = walkRecordSchema.safeParse(record);
  if (!parsed.success || parsed.data.id !== sessionId) return undefined;
  const id = sessionWalkParentId(parsed.data);
  return { id, viaWorkflowLink: !parsed.data.parentID && id !== null };
};

export const isOperatorChildSession = (record: SessionRecord | readonly unknown[] | null | undefined) => childOwnerOf(record) !== null;

const createdSchema = z.object({
  type: z.literal('session.created'),
  properties: z.object({
    sessionID: z.string().min(1),
    info: z.object({ parentID: z.string().min(1).optional() }).optional(),
  }),
});

const deletedSchema = z.object({
  type: z.literal('session.deleted'),
  properties: z.object({ sessionID: z.string().min(1) }),
});

export function createSessionLineage({ limit = DEFAULT_LIMIT }: { limit?: number } = {}) {
  const isChildById = new Map<string, boolean>();

  const remember = (sessionId: string, parentId: string | null) => {
    if (!sessionId) return;
    isChildById.delete(sessionId);
    isChildById.set(sessionId, Boolean(parentId));
    while (isChildById.size > limit) {
      const oldest = isChildById.keys().next();
      if (!oldest.done) isChildById.delete(oldest.value);
    }
  };

  const observe = (payload: SessionEvent | null | undefined) => {
    const type = payload?.type;
    if (type !== 'session.created' && type !== 'session.deleted') return;
    const created = createdSchema.safeParse(payload);
    if (created.success) {
      remember(created.data.properties.sessionID, created.data.properties.info?.parentID ?? null);
      return;
    }
    const deleted = deletedSchema.safeParse(payload);
    if (deleted.success) isChildById.delete(deleted.data.properties.sessionID);
  };

  const isChild = (sessionId: string) => isChildById.get(sessionId);

  const noteMetadata = (sessionId: string, metadata: SessionMetadata | null | undefined) => {
    const parentId = sessionParentId({ metadata });
    if (parentId) {
      remember(sessionId, parentId);
      return false;
    }
    return isChildById.get(sessionId) === true && isChildById.delete(sessionId);
  };

  return { observe, remember, isChild, noteMetadata };
}
