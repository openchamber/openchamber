import { effect, untracked, type Accessor } from "nsh";
import type { SessionMetadataChanges } from "openchamber-native";
import { z } from "zod";

import type { Metadata, Session } from "@/lib/opencode/model";
import { operatorChildParentId } from "@/lib/sessionOperatorChild";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { workflowAgentParentId } from "../app/sidebar/session-lineage";

const metadataSchema = z.record(z.string(), z.json());

export const parsedMetadata = (raw: string): Metadata | undefined => {
  try {
    const parsed = metadataSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

export const linkedParentId = (metadata: Metadata | undefined): string | undefined => (
  workflowAgentParentId(metadata) ?? operatorChildParentId(metadata)
);

const withAnnouncedMetadata = (session: Session, metadata: Metadata): Session => {
  const next: Session = { ...session, metadata };
  if (session.parentID !== linkedParentId(session.metadata)) return next;
  const parentID = linkedParentId(metadata);
  if (parentID) next.parentID = parentID;
  else delete next.parentID;
  return next;
};

export function applySessionMetadataChanges(changes: SessionMetadataChanges, after: number): number {
  const store = useGlobalSessionsStore.getState();
  const updated = changes.items.flatMap((change) => {
    if (change.revision <= after) return [];
    const held = store.entityById.get(change.sessionId);
    const metadata = parsedMetadata(change.metadata);
    return held && metadata ? [withAnnouncedMetadata(held, metadata)] : [];
  });
  if (updated.length > 0) store.upsertSessions(updated);
  return Math.max(after, changes.revision);
}

export function bridgeSessionMetadata(changes: Accessor<SessionMetadataChanges>): void {
  // From the start of native sync, not from this mount: the app root remounts (the test build's
  // "What works" screen) while native sync keeps running, and each retained change is the latest
  // announcement for its session, so applying it again is what React's event handling would hold.
  let applied = 0;
  effect(() => {
    const current = changes();
    untracked(() => {
      applied = applySessionMetadataChanges(current, applied);
    });
  });
}
