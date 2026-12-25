import type { Accessor, Signal } from "nsh";
import { useContext, useEffect, useMemo } from "react";

import { useMobileAppActions } from "@/apps/mobileAppContext";
import { resolveDraftPinnedKnowledge } from "@/components/chat/work-status/draftKnowledge";
import { resolveLoadedSkillTarget } from "@/components/chat/work-status/loadedSkills";
import type { LoadedSkill } from "@/components/chat/work-status/loadedSkills";
import { openSkillSettings } from "@/components/sections/skills/openSkillSettings";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useProjectContextOwner } from "@/hooks/useProjectContextOwner";
import { runBackgroundNetworkTask } from "@/lib/background-network";
import { resolveProjectContextId } from "@/lib/projectContextApi";
import type { ProjectPlanLink } from "@/lib/projectContextApi";
import { observeProjectContext } from "@/lib/projectContextSync";
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { setSessionProjectContextPin } from "@/lib/sessionKnowledgeApi";
import type { SessionKnowledgeSummary } from "@/lib/sessionKnowledgeApi";
import { useProjectContextStore } from "@/stores/useProjectContextStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { selectSkillsForDirectory, useSkillsStore } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { sameJson } from "../../state/same-json";
import type { WorkStatusContextSectionProps } from "../../ui/work-status-context-section";

type PlanScope = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  visible: Accessor<boolean>;
  knowledge: Signal<SessionKnowledgeSummary>;
};
type PlanInputs = Pick<WorkStatusContextSectionProps,
  "isDraft" | "linkedPlans" | "canOpenPlans" | "onOpenPlan" | "onUnpinNote" | "onUnpinPlan" | "onOpenSkill">;

const NO_PLANS: ProjectPlanLink[] = [];
const NO_PINS = { notes: [], plans: [] };

function useLinkedPlans(sessionId: string | null, directory: string | null, visible: boolean) {
  const project = useProjectContextOwner(directory);
  const contextId = project ? resolveProjectContextId(project) : null;
  const plans = useProjectContextStore((state) => (contextId ? state.entries[contextId]?.plans : undefined) ?? NO_PLANS);
  const id = project?.id;
  const path = project?.path;
  useEffect(() => {
    if (!visible || !sessionId || !id || !path) return;
    const observed = { id, path };
    return observeProjectContext(observed, () => runBackgroundNetworkTask(
      () => useProjectContextStore.getState().load(observed, { force: true }),
    ));
  }, [id, path, sessionId, visible]);
  const linked = useMemo(
    () => (sessionId ? plans.filter((plan) => plan.session?.sessionId === sessionId) : NO_PLANS),
    [plans, sessionId],
  );
  return { project, linked };
}

function useDraftKnowledge(sessionId: string | null, directory: string | null, visible: boolean) {
  const draft = useSessionUIStore((state) => state.newSessionDraft);
  const worktrees = useSessionUIStore((state) => state.availableWorktreesByProject);
  const projects = useProjectsStore((state) => state.projects);
  const isDraft = sessionId === null && draft.open;
  const project = useMemo(() => {
    if (!isDraft) return null;
    return projects.find(({ id }) => id === draft.selectedProjectId)
      ?? resolveProjectForSessionDirectory(projects, worktrees, draft.directoryOverride ?? directory);
  }, [directory, draft.directoryOverride, draft.selectedProjectId, isDraft, projects, worktrees]);
  const id = project?.id;
  const path = project?.path;
  useEffect(() => {
    if (visible && id && path) void useProjectContextStore.getState().load({ id, path });
  }, [id, path, visible]);
  const entry = useProjectContextStore((state) => (id && path ? state.entries[resolveProjectContextId({ id, path })] : undefined));
  const pins = draft.projectContextPins;
  const pinned = useMemo(
    () => (isDraft ? resolveDraftPinnedKnowledge(entry?.notes ?? [], entry?.plans ?? [], pins ?? NO_PINS) : null),
    [entry?.notes, entry?.plans, isDraft, pins],
  );
  return { isDraft, pinned };
}

export function createWorkStatusPlans({ sessionId, directory, visible, knowledge }: PlanScope) {
  const plans = useHook(() => useLinkedPlans(sessionId(), directory(), visible()));
  const linked = memo(() => plans().linked, sameJson);
  const draft = useHook(() => useDraftKnowledge(sessionId(), directory(), visible()));
  const host = useHook(() => ({ mobile: useMobileAppActions(), editor: useContext(RuntimeAPIContext)?.editor }));

  const openPlan = ({ id, title }: ProjectPlanLink) => {
    const at = directory();
    const { project } = plans();
    if (!project || !at) return;
    const { mobile } = host();
    if (mobile) mobile.openPlan({ id, title, projectRef: project });
    else useUIStore.getState().openProjectKnowledgePlan(at, resolveProjectContextId(project), id);
  };
  const unpin = (kind: "note" | "plan", id: string) => {
    if (draft().isDraft) {
      useSessionUIStore.getState().setDraftProjectContextPin(kind, id, false);
      return;
    }
    const session = sessionId();
    const at = directory();
    if (!session || !at) return;
    void setSessionProjectContextPin(at, session, kind, id, false).then((pins) => {
      if (!pins) return;
      knowledge.update((held) => (kind === "note"
        ? { ...held, notes: held.notes.filter((note) => note.id !== id) }
        : { ...held, plans: held.plans.filter((plan) => plan.id !== id) }));
    });
  };
  const unpinNote = (id: string) => unpin("note", id);
  const unpinPlan = (id: string) => unpin("plan", id);
  const openSkill = (skill: LoadedSkill): "settings" | "file" => {
    const at = directory();
    const target = resolveLoadedSkillTarget(skill, selectSkillsForDirectory(useSkillsStore.getState(), at));
    if (target.kind === "settings") {
      openSkillSettings(target.name, at);
      return "settings";
    }
    const { editor, mobile } = host();
    if (editor) void editor.openFile(target.path);
    else if (at) {
      useUIStore.getState().openContextFile(at, target.path);
      mobile?.openFiles();
    }
    return "file";
  };

  const inputs = (): PlanInputs => ({
    isDraft: draft().isDraft,
    linkedPlans: linked(),
    canOpenPlans: Boolean(plans().project && directory()),
    onOpenPlan: openPlan,
    onUnpinNote: unpinNote,
    onUnpinPlan: unpinPlan,
    onOpenSkill: openSkill,
  });
  const shownKnowledge = (held: SessionKnowledgeSummary): SessionKnowledgeSummary => {
    const { pinned } = draft();
    return pinned ? { ...held, ...pinned } : held;
  };
  return { inputs, shownKnowledge };
}
