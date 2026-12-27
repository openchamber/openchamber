// The draft's targets, read as React's useComposerDraftTarget reads them: the projects and the
// draft state from the stores. `target` follows them; `current` reads them once, for a handler.
import { computed, signal, type Accessor } from "nsh";

import { useNodesStore } from "@/lib/locations/nodes-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { select, snapshot } from "../../state/bind";
import { selectShownDraft } from "../draft/draft-exit";
import { createDraftMachines } from "../draft/draft-machines";
import { deriveDraftTarget, type DraftTarget, type DraftTargetInput } from "../draft/draft-target";
import { draftTargetRefresh } from "./draft-target-refresh";

const inputOf = (
  configured: { projects: DraftTargetInput["projects"]; activeProjectId: string | null },
  ui: { newSessionDraft: DraftTargetInput["draft"]; availableWorktreesByProject: DraftTargetInput["worktreesByProject"] },
  machines: { nodes: DraftTargetInput["machines"]; loaded: boolean },
): DraftTargetInput => ({
  projects: configured.projects,
  activeProjectId: configured.activeProjectId,
  draft: ui.newSessionDraft,
  worktreesByProject: ui.availableWorktreesByProject,
  machines: machines.nodes,
  machinesLoaded: machines.loaded,
  chatLabel: t("layout.mainTab.chat"),
  thisComputerLabel: t("chat.chatInput.machines.thisComputer"),
  unnamedMachineLabel: t("sessions.sidebar.grouping.machineUnnamed"),
});

export function readDraftTarget() {
  const projects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const newDraft = selectShownDraft();
  const worktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const nodes = select(useNodesStore, (state) => state.nodes);
  const loaded = select(useNodesStore, (state) => state.loaded);
  const target = computed<DraftTarget>(() => deriveDraftTarget(inputOf(
    { projects: projects(), activeProjectId: activeProjectId() },
    { newSessionDraft: newDraft(), availableWorktreesByProject: worktrees() },
    { nodes: nodes(), loaded: loaded() },
  )));
  const current = (): DraftTarget => deriveDraftTarget(inputOf(snapshot(useProjectsStore), snapshot(useSessionUIStore), snapshot(useNodesStore)));
  return { newDraft, target, current };
}

export function createDraftTargetState(shown: Accessor<boolean>) {
  const { newDraft, target, current } = readDraftTarget();
  const refreshes = signal(0);
  const refresh = draftTargetRefresh(target, () => newDraft().open, () => refreshes.update((count) => count + 1));
  const machines = createDraftMachines(target, shown, refreshes);
  return { newDraft, target, current, refresh, machines };
}
