import { checkIsGitRepository } from "@/lib/gitApi";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { createQuickWorktree } from "@/lib/worktreeSessionCreator";
import {
  createPendingDraftWorktreeRequest,
  rejectPendingDraftWorktreeRequest,
  resolvePendingDraftWorktreeRequest,
  waitForPendingDraftWorktreeRequest,
} from "@/lib/worktrees/pendingDraftWorktree";
import type { ProjectRef } from "@/lib/worktrees/worktreeManager";
import { resolveStartDirectory } from "@/lib/worktrees/worktreeStartDirectory";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore, type NewSessionDraftState } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { toast } from "../../ui/toast";

type QuickWorktreeOperations = {
  isRepository: (directory: string) => Promise<boolean>;
  create: (project: ProjectRef) => Promise<{ path: string } | null>;
};

const operations: QuickWorktreeOperations = {
  isRepository: checkIsGitRepository,
  create: (project) => createQuickWorktree(project, { cancelOnTrustDismiss: true }),
};

let creating = false;

const sameDraftIntent = (current: NewSessionDraftState, expected: NewSessionDraftState): boolean =>
  current.draftId === expected.draftId && current.open === expected.open
  && current.target === expected.target && current.selectedProjectId === expected.selectedProjectId
  && current.directoryOverride === expected.directoryOverride
  && current.bootstrapPendingDirectory === expected.bootstrapPendingDirectory
  && current.pendingWorktreeRequestId === expected.pendingWorktreeRequestId
  && current.preserveDirectoryOverride === expected.preserveDirectoryOverride;

const cancelled = () => new Error(t("gitView.operation.state.cancelled"));

export async function createDraftQuickWorktree(requestedProject: ProjectRef | null = null, worktree = operations): Promise<string | null> {
  const initial = useSessionUIStore.getState();
  const previous = initial.newSessionDraft;
  if (creating || (previous.open && previous.target === "chat")) return null;
  const project = requestedProject ?? useProjectsStore.getState().getActiveProject();
  if (!project?.path) {
    toast.error(t("session.newWorktree.error.noActiveProject"));
    return null;
  }

  creating = true;
  const sameRuntime = captureRuntimeInstance();
  try {
    const probe = () => worktree.isRepository(project.path).catch(() => false);
    const onMachine = nodeIdOfLocation(project.path) !== null;
    const isRepository = onMachine || await probe();
    const current = useSessionUIStore.getState();
    const beforeRequest = current.newSessionDraft;
    if (!sameRuntime() || !sameDraftIntent(beforeRequest, previous) || current.currentSessionId !== initial.currentSessionId
      || (!requestedProject && useProjectsStore.getState().getActiveProject()?.id !== project.id)) return null;
    if (!isRepository) {
      toast.error(t("gitView.empty.notGitRepository"));
      return null;
    }

    const requestId = createPendingDraftWorktreeRequest();
    void waitForPendingDraftWorktreeRequest(requestId).catch(() => undefined);
    const target = {
      directoryOverride: requestedProject ? project.path : beforeRequest.directoryOverride ?? project.path,
      pendingWorktreeRequestId: requestId,
      preserveDirectoryOverride: true,
    };
    if (beforeRequest.open) current.overrideNewSessionDraftTarget({ ...target, selectedProjectId: project.id });
    else current.openNewSessionDraft({ ...target, selectedProjectId: project.id });

    const requested = useSessionUIStore.getState().newSessionDraft;
    const activeDraft = () => {
      const state = useSessionUIStore.getState();
      const draft = state.newSessionDraft;
      return sameRuntime() && draft.open && draft.draftId === requested.draftId ? state : null;
    };
    const requestOwner = () => {
      const state = activeDraft();
      return state?.newSessionDraft.pendingWorktreeRequestId === requestId ? state : null;
    };
    const rollback = () => {
      const owner = requestOwner();
      if (!owner) return;
      if (!sameDraftIntent(owner.newSessionDraft, requested)) {
        owner.setPendingDraftWorktreeRequest(null);
        return;
      }
      if (!beforeRequest.open) {
        owner.closeNewSessionDraft();
        return;
      }
      owner.overrideNewSessionDraftTarget({
        selectedProjectId: beforeRequest.selectedProjectId,
        directoryOverride: beforeRequest.directoryOverride,
        pendingWorktreeRequestId: beforeRequest.pendingWorktreeRequestId,
        preserveDirectoryOverride: beforeRequest.preserveDirectoryOverride,
      });
    };
    try {
      const projectRef = { id: project.id, path: project.path };
      if (onMachine && !await probe()) {
        if (requestOwner()) toast.error(t("gitView.empty.notGitRepository"));
        rejectPendingDraftWorktreeRequest(requestId, cancelled());
        rollback();
        return null;
      }
      if (!sameRuntime()) throw cancelled();
      const created = await worktree.create(projectRef);
      if (!created) {
        rejectPendingDraftWorktreeRequest(requestId, cancelled());
        rollback();
        return null;
      }
      if (!sameRuntime()) throw cancelled();
      const { directory } = await resolveStartDirectory(projectRef, created.path);
      if (!sameRuntime()) throw cancelled();
      const currentDraft = activeDraft();
      if (currentDraft && !sameDraftIntent(currentDraft.newSessionDraft, requested)) {
        rejectPendingDraftWorktreeRequest(requestId, cancelled());
        requestOwner()?.setPendingDraftWorktreeRequest(null);
        return created.path;
      }
      resolvePendingDraftWorktreeRequest(requestId, directory);
      if (currentDraft) {
        const resolvedTarget = {
          selectedProjectId: project.id,
          directoryOverride: directory,
          pendingWorktreeRequestId: null,
          bootstrapPendingDirectory: created.path,
          preserveDirectoryOverride: true,
        };
        currentDraft.overrideNewSessionDraftTarget(resolvedTarget);
        if (sameRuntime() && sameDraftIntent(useSessionUIStore.getState().newSessionDraft, { ...requested, ...resolvedTarget })) {
          useDirectoryStore.getState().setDirectory(directory, { showOverlay: false });
        }
      }
      return created.path;
    } catch (error) {
      const title = t("session.newWorktree.error.createWorktreeFailed");
      const failure = error instanceof Error ? error : new Error(title);
      rejectPendingDraftWorktreeRequest(requestId, failure);
      const owner = requestOwner();
      if (owner && sameDraftIntent(owner.newSessionDraft, requested)) toast.error(title, { description: failure.message });
      rollback();
      return null;
    }
  } finally {
    creating = false;
  }
}
