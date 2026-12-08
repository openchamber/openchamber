import { withStoredSessionMode } from '../permission-auto-accept/runtime.js';
import type { PermissionMode } from '../permission-auto-accept/modes.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import { isRecord, isString } from '../shared/object-guards.js';

export interface StoredSessionState {
  metadata: Record<string, SessionMetadata>;
  modes: ReadonlyMap<string, PermissionMode>;
}

const RETIRED_SESSION_METADATA_KEYS = ['knowledge_context_delivered'];

const hasMetadataFields = (value: unknown): value is { openchamber?: unknown } => value != null;

export const withoutRetiredMetadataKeys = <Metadata>(metadata: Metadata) => {
  const openchamber = hasMetadataFields(metadata) ? metadata.openchamber : undefined;
  if (!isRecord(openchamber) || !RETIRED_SESSION_METADATA_KEYS.some((key) => key in openchamber)) return metadata;
  const kept = { ...openchamber };
  for (const key of RETIRED_SESSION_METADATA_KEYS) delete kept[key];
  return { ...metadata, openchamber: kept };
};

export const readStoredSessionState = async (getStoredSessionState: (() => Promise<StoredSessionState | null>) | null) => {
  if (!getStoredSessionState) return null;
  try {
    const stored = await getStoredSessionState();
    return stored && (Object.keys(stored.metadata).length > 0 || stored.modes.size > 0) ? stored : null;
  } catch (error) {
    console.warn('[proxy] session metadata unavailable:', (isRecord(error) ? error.message : undefined) ?? error);
    return null;
  }
};

export const withStoredSessionState = <Session>(session: Session, { metadata, modes }: StoredSessionState): Session => {
  if (!isRecord(session) || !isString(session.id)) return session;
  const ours = metadata[session.id];
  const served = isRecord(ours) ? { ...session, metadata: withoutRetiredMetadataKeys(ours) } : session;
  return withStoredSessionMode(served, modes);
};
