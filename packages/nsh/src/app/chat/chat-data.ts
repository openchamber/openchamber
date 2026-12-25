import type { Accessor } from "nsh";
import type { SessionRow } from "openchamber-native";
import { z } from "zod";

import type { Metadata, Session } from "@/lib/opencode/model";
import type { ContextObligatoryMessage } from "@/lib/contextObligatoryMessages";
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { normalizePath } from "@/lib/pathNormalization";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { LoadContexts } from "../../chat/message-contexts";
import type { TranscriptSource } from "../../sources/transcript-source";
import type { ForkSessionExecution } from "../../ui/fork-session-dialog";
import type { ReadSelectionRecords } from "./message-selection";
import type { persistedTranscript } from "./persisted-transcript";
import type { WorkStatusSources } from "./work-status-sections";

export type OpenedSession = { session: string; loaded: boolean; cacheOnly?: boolean; failed?: boolean; missing?: boolean; hasOlder?: boolean; loadingOlder?: boolean };

export type ListedSession = SessionRow & { parentId?: string | null; directory?: string };

export type ChatData = {
  opened: Accessor<OpenedSession>;
  connectionError: Accessor<string | null>;
  sessions: Accessor<readonly ListedSession[]>;
  openSession: (sessionId: string) => void;
  readAgain: (sessionId: string) => Promise<void>;
  persisted?: typeof persistedTranscript;
  loadOlder?: (sessionId: string) => Promise<void>;
  checkMessage?: (sessionId: string, messageId: string, directory: string | null) => Promise<"exists" | "missing" | "unknown">;
  sessionMissing?: (sessionId: string, directory: string) => Promise<void>;
  abort: (sessionId: string) => Promise<void>;
  source: TranscriptSource;
  contexts?: LoadContexts;
  workStatus?: WorkStatusSources;
  readRecords?: ReadSelectionRecords;
  messageActions?: {
    readText: (sessionId: string, messageId: string, directory: string) => Promise<string>;
    readSession?: (sessionId: string, directory: string) => Promise<Session>;
    setPin: (sessionId: string, directory: string, message: ContextObligatoryMessage, pinned: boolean) => Promise<unknown>;
    fork: (sessionId: string, messageId: string, directory: string, after: boolean, isCurrent: () => boolean) => Promise<Session | null>;
    startFromAnswer?: (sessionId: string, answer: string, directory: string, execution: ForkSessionExecution, isCurrent: () => boolean) => Promise<Session | null>;
    revert?: (sessionId: string, messageId: string, directory: string, files: boolean, working: boolean, isCurrent: () => boolean) => Promise<{ filesUnchanged: boolean }>;
    restore?: (sessionId: string, directory: string, isCurrent: () => boolean) => Promise<void>;
  };
};

export function answerForkProject(sessionId: string, directory: string) {
  const projects = useProjectsStore.getState().projects;
  const { availableWorktreesByProject, worktreeMetadata } = useSessionUIStore.getState();
  return resolveProjectForSessionDirectory(projects, availableWorktreesByProject, worktreeMetadata.get(sessionId)?.projectDirectory ?? null)
    ?? resolveProjectForSessionDirectory(projects, availableWorktreesByProject, directory);
}

export type ParentSession = { id: string; directory: string | null; title?: string };

export type PromptSession = Pick<Session, "metadata" | "parentID"> & { directory?: string | null };

export function resolveParentSession(
  sessions: readonly ListedSession[],
  sessionId: string | null,
  directory: string | null,
  indexed?: PromptSession,
): ParentSession | null {
  if (!sessionId) return null;
  const current = sessions.find((row) => row.id === sessionId);
  const parentId = current?.parentId ?? indexed?.parentID;
  if (!parentId) return null;
  const parent = sessions.find((row) => row.id === parentId);
  if (parent) return { id: parent.id, directory: parent.directory ?? directory, title: parent.title };
  // The native lists can miss a session (a just-started child, a windowed one); React resolves
  // both ends from the sync state, so the global index is the fallback for the parent's title
  // and directory as well.
  const held = useGlobalSessionsStore.getState().entityById.get(parentId);
  return { id: parentId, directory: held?.directory ?? current?.directory ?? directory, title: held?.title };
}

const rowMetadataSchema = z.string().transform((raw, context) => {
  try {
    const value: unknown = JSON.parse(raw);
    return value;
  } catch {
    context.addIssue({ code: "custom", message: "metadata is not JSON" });
    return z.NEVER;
  }
}).pipe(z.record(z.string(), z.json()));

export const parseRowMetadata = (raw: string | null | undefined): Metadata | undefined => rowMetadataSchema.safeParse(raw).data;

export function resolvePromptSession(
  sessions: readonly ListedSession[],
  sessionId: string | null,
  indexed: Session | undefined,
): PromptSession | undefined {
  if (!sessionId) return undefined;
  const row = sessions.find((item) => item.id === sessionId);
  const directory = normalizePath(row?.directory) ?? (indexed ? resolveGlobalSessionDirectory(indexed) : null);
  if (row) return { metadata: parseRowMetadata(row.metadata), parentID: row.parentId ?? undefined, directory };
  return indexed ? { metadata: indexed.metadata, parentID: indexed.parentID, directory } : undefined;
}
