import type { Session } from "@/lib/opencode/model";
import type { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import type { useGuestsStore } from "@/lib/guests/store";
import type { useProjectsStore } from "@/stores/useProjectsStore";
import type { useUIStore } from "@/stores/useUIStore";
import type { useSessionUIStore } from "@/sync/session-ui-store";
import type { useSessionWorktreeStore } from "@/sync/session-worktree-store";
import { formatSessionWorktreeBadge, getAttachedSessionDirectory } from "@/sync/session-worktree-contract";
import { findWorktreeHoldingDirectory } from "@/lib/worktrees/worktreePaths";
import { isChatDirectoryForHome } from "@/lib/chatDirectories";
import { nodeIdOfLocation, spaceIdOfLocation } from "@/lib/locations/location";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";

import type { HeaderSessionLabel, HeaderSurface } from "../../ui/header";

type SessionUIState = ReturnType<typeof useSessionUIStore.getState>;
type GlobalSessionsState = ReturnType<typeof useGlobalSessionsStore.getState>;
type ProjectsState = ReturnType<typeof useProjectsStore.getState>;
type WorktreeState = ReturnType<typeof useSessionWorktreeStore.getState>;
type Attachment = ReturnType<WorktreeState["getAttachment"]>;

export const normalizeDirectory = (value: string | null | undefined): string => {
  if (!value) return "";
  const replaced = value.replace(/\\/g, "/");
  return replaced === "/" ? "/" : replaced.replace(/\/+$/, "");
};

export function sessionLabel(state: GlobalSessionsState, id: string | null | undefined): HeaderSessionLabel | null {
  if (!id) return null;
  const active = state.activeSessions.find((session) => session.id === id);
  const session = active ?? state.archivedSessions.find((candidate) => candidate.id === id);
  if (!session) return null;
  return { title: session.title ?? null, directory: session.directory ?? null, archived: !active };
}

export function nativeSessionLabel(sessions: readonly Session[], id: string | null | undefined): HeaderSessionLabel | null {
  if (!id) return null;
  const session = sessions.find((candidate) => candidate.id === id);
  return session ? { title: session.title ?? null, directory: session.directory ?? null, archived: Boolean(session.time?.archived) } : null;
}

export const sameLabel = (a: HeaderSessionLabel | null, b: HeaderSessionLabel | null): boolean =>
  a === b || (!!a && !!b && a.title === b.title && a.directory === b.directory && a.archived === b.archived);

export function activeProject(state: ProjectsState): { label?: string | null; path: string } | null {
  if (!state.activeProjectId) return null;
  const project = state.projects.find((candidate) => candidate.id === state.activeProjectId);
  return project ? { label: project.label ?? null, path: project.path } : null;
}

export const sameProject = (a: { label?: string | null; path: string } | null, b: { label?: string | null; path: string } | null): boolean =>
  a === b || (!!a && !!b && a.label === b.label && a.path === b.path);

export function worktreeBadge(attachment: Attachment, labels: { pending: string; missing: string }): { label: string; warning: boolean } | null {
  if (!attachment) return null;
  const kind = attachment.legacy ? "legacy"
    : attachment.degraded ? "degraded"
    : attachment.worktreeStatus === "pending" ? "pending"
    : attachment.worktreeStatus === "missing" ? "missing"
    : attachment.worktreeStatus === "invalid" ? "invalid"
    : attachment.attentionReason ? "attention"
    : null;
  if (!kind) return null;
  return { label: formatSessionWorktreeBadge(attachment, labels), warning: kind === "attention" || kind === "invalid" || kind === "missing" };
}

export const sameBadge = (a: { label: string; warning: boolean } | null, b: { label: string; warning: boolean } | null): boolean =>
  a === b || (!!a && !!b && a.label === b.label && a.warning === b.warning);

export function openDirectory(ui: SessionUIState, sessionDirectory: string | null | undefined, draftSpace: DraftSpaceTarget | null): string {
  const id = ui.currentSessionId;
  const worktree = id ? normalizeDirectory(ui.worktreeMetadata.get(id)?.path ?? "") : "";
  const draft = ui.newSessionDraft?.open
    ? normalizeDirectory(ui.newSessionDraft.bootstrapPendingDirectory ?? ui.newSessionDraft.directoryOverride ?? "")
    : "";
  return worktree || normalizeDirectory(sessionDirectory) || (panelContentDirectory(draftSpace, draft) ?? "");
}

export function worktreeBranch(ui: SessionUIState, sessionDirectory: string | null | undefined, gitBranch: string | null): string | null {
  if (gitBranch) return gitBranch;
  const id = ui.currentSessionId;
  const ownBranch = id ? ui.worktreeMetadata.get(id)?.branch?.trim() || null : null;
  if (ownBranch) return ownBranch;
  const worktree = id ? normalizeDirectory(ui.worktreeMetadata.get(id)?.path ?? "") : "";
  const candidate = normalizeDirectory(worktree || normalizeDirectory(sessionDirectory));
  if (!candidate) return null;
  for (const worktrees of ui.availableWorktreesByProject.values()) {
    const branch = findWorktreeHoldingDirectory(worktrees, candidate)?.branch?.trim();
    if (branch) return branch;
  }
  return null;
}

export function chatContext(ui: SessionUIState, sessionDirectory: string | null | undefined, homeDirectory: string | null | undefined): boolean {
  if (ui.newSessionDraft?.open) return ui.newSessionDraft.target === "chat";
  return isChatDirectoryForHome(normalizeDirectory(sessionDirectory) || ui.currentSessionDirectory, homeDirectory);
}

export const hasLocationMark = (directory: string): boolean => Boolean(spaceIdOfLocation(directory) || nodeIdOfLocation(directory));

type UIState = ReturnType<typeof useUIStore.getState>;
type Guest = ReturnType<typeof useGuestsStore.getState>["guests"][number];

export function activeSurface(ui: UIState, guests: readonly Guest[], projects: ProjectsState["projects"], runTitle: string | null): HeaderSurface | null {
  const guest = ui.openGuestPageId ? guests.find((entry) => entry.id === ui.openGuestPageId) : undefined;
  if (guest) return { kind: "guest", title: guest.pageTitle ?? guest.name };
  if (ui.isScheduledTasksDialogOpen) return { kind: "scheduled" };
  if (ui.isArchivePageOpen) return { kind: "archive" };
  if (ui.isIntegrationsCatalogOpen) return { kind: "catalog" };
  if (ui.isUsageStatsPageOpen) return { kind: "usage" };
  if (ui.isSourceBoardOpen) return { kind: "source-board" };
  if (ui.isOverviewOpen) return { kind: "overview" };
  const spacesProjectId = ui.isolatedSpacesEnabled ? ui.spacesPageProjectId : null;
  const projectId = ui.worktreesPageProjectId ?? spacesProjectId;
  const project = projectId ? projects.find((entry) => entry.id === projectId) : undefined;
  const projectLabel = project?.label?.trim() || project?.path?.split("/").pop() || "";
  if (ui.worktreesPageProjectId) return { kind: "worktrees", project: projectLabel };
  if (spacesProjectId) return { kind: "spaces", project: projectLabel };
  if (ui.runOverviewKey) return { kind: "run", title: runTitle };
  return null;
}

export const sameSurface = (a: HeaderSurface | null, b: HeaderSurface | null): boolean =>
  a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

export function effectiveDirectory(ui: SessionUIState, attachment: Attachment): string | undefined {
  if (ui.currentSessionId) {
    const own = ui.currentSessionDirectory || getAttachedSessionDirectory(attachment) || ui.worktreeMetadata.get(ui.currentSessionId)?.path;
    if (own) return own;
  }
  const draft = ui.newSessionDraft;
  if (draft?.open && (draft.bootstrapPendingDirectory || draft.directoryOverride)) {
    return (draft.bootstrapPendingDirectory || draft.directoryOverride) ?? undefined;
  }
  return undefined;
}
