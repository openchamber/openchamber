// The draft's targets, read as React's useComposerDraftTarget reads them: the projects and the
// draft state from the stores. `target` follows them; `current` reads them once, for a handler.
import { computed } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { select, snapshot } from "../../state/bind";
import { selectShownDraft } from "../draft/draft-exit";
import { deriveDraftTarget, type DraftTarget, type DraftTargetInput } from "../draft/draft-target";
import { draftTargetRefresh } from "./draft-target-refresh";

const inputOf = (
  configured: { projects: DraftTargetInput["projects"]; activeProjectId: string | null },
  ui: { newSessionDraft: DraftTargetInput["draft"]; availableWorktreesByProject: DraftTargetInput["worktreesByProject"] },
): DraftTargetInput => ({
  projects: configured.projects,
  activeProjectId: configured.activeProjectId,
  draft: ui.newSessionDraft,
  worktreesByProject: ui.availableWorktreesByProject,
  chatLabel: t("layout.mainTab.chat"),
});

export function createDraftTargetState() {
  const projects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const newDraft = selectShownDraft();
  const worktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const target = computed<DraftTarget>(() => deriveDraftTarget(inputOf(
    { projects: projects(), activeProjectId: activeProjectId() },
    { newSessionDraft: newDraft(), availableWorktreesByProject: worktrees() },
  )));
  const current = (): DraftTarget => deriveDraftTarget(inputOf(snapshot(useProjectsStore), snapshot(useSessionUIStore)));
  const refresh = draftTargetRefresh(target, () => newDraft().open);
  return { newDraft, target, current, refresh };
}
