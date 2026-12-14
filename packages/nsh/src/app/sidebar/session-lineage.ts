import { z } from "zod";

import { parseMetadata } from "@/lib/metadataParse";
import type { Metadata, Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { getBtwOriginalSessionID, isBtwSession, wasPromotedBtwSession } from "@/lib/sessionBtwMetadata";
import { getOriginalSessionID, isReviewSession } from "@/lib/sessionReviewMetadata";

const workflowAgentMarkSchema = z.object({ openchamber: z.object({ kind: z.literal("workflow-agent") }) });
const workflowAgentLinkSchema = z.object({
  openchamber: z.object({ kind: z.literal("workflow-agent"), parentID: z.string().min(1) }),
});
const runAgentSchema = z.object({ openchamber: z.object({ kind: z.literal("workflow-agent"), parentKind: z.literal("run") }) });
const openchamberNamespaceSchema = z.object({ openchamber: z.record(z.string(), z.json()) });

export const isWorkflowAgentSession = (session: Session | null | undefined): boolean => (
  parseMetadata(workflowAgentMarkSchema, session?.metadata).success
);

export const workflowAgentParentId = (metadata: Metadata | undefined): string | undefined => (
  parseMetadata(workflowAgentLinkSchema, metadata).data?.openchamber.parentID
);

export const isSessionlessWorkflowAgent = (session: Session | null | undefined): boolean => (
  parseMetadata(runAgentSchema, session?.metadata).success
);

const getSessionOriginId = (session: Session): string | null => {
  if (isReviewSession(session)) return getOriginalSessionID(session);
  if (isBtwSession(session) || wasPromotedBtwSession(session)) {
    return getBtwOriginalSessionID(session) ?? (session.fork?.sessionID?.trim() || null);
  }
  return null;
};

const isMultiRunLane = (session: Session): boolean => Object.hasOwn(
  parseMetadata(openchamberNamespaceSchema, session.metadata).data?.openchamber ?? {},
  "multirun",
);

const sameFolder = (left: Session, right: Session): boolean => {
  const leftDirectory = normalizePath(left.directory ?? null);
  return leftDirectory !== null && leftDirectory === normalizePath(right.directory ?? null);
};

export const isSubagentSession = (session: Session): boolean => Boolean(
  session.parentID && !isReviewSession(session) && !isBtwSession(session) && !wasPromotedBtwSession(session),
);

export const resolveSessionNestingParentId = (
  session: Session,
  lookup: (sessionId: string) => Session | undefined,
): string | null => {
  if (session.parentID) return session.parentID;
  if (session.time?.archived || isMultiRunLane(session)) return null;
  const originId = getSessionOriginId(session);
  if (!originId || originId === session.id) return null;
  const origin = lookup(originId);
  if (!origin || origin.time?.archived || !sameFolder(session, origin)) return null;
  const seen = new Set<string>([session.id]);
  let current: Session | undefined = origin;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const next: string | null = current.parentID ?? getSessionOriginId(current);
    if (!next) return originId;
    if (seen.has(next)) return next === session.id ? null : originId;
    current = lookup(next);
  }
  return originId;
};
