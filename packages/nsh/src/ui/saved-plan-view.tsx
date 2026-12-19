import { colorScheme, effect, signal, untracked } from "nsh";

import { registerOpenPlan } from "@/components/session/project-context/openPlanViews";
import { useSessionKnowledgePins } from "@/components/session/project-context/useSessionKnowledgePins";
import { observeProjectContext } from "@/lib/projectContextSync";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { fetchProjectPlan, parsePlanMarkdown, resolveProjectContextId } from "@/lib/projectContextApi";
import type { SavedProjectPlanTarget } from "@/lib/projectContextApi";
import { watchFileOnScreen } from "@/lib/watchedFiles";
import { useProjectContextStore } from "@/stores/useProjectContextStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { memo, select, track } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { localStorage } from "../state/storage";
import type { ToolbarAction } from "./action-toolbar/action-toolbar";
import { InlineCommentsContext } from "./inline-comments";
import { PlanActions } from "./plan-actions";
import { planSaves, PlanView } from "./plan-view";
import type { PlanDocument, PlanViewProps } from "./plan-view";
import { toast } from "./toast";

export type SavedPlanViewProps = Omit<PlanViewProps, "document" | "progress" | "savePlan" | "parsePlanMarkdown" | "onRegisterOpenPlan" | "readDocument" | "subscribeChanges" | "pollIntervalMs" | "defaultMode" | "onModeChange" | "entryActions" | "parallelRunOff" | "documentAssets" | "editorFontSize" | "comments"> & {
  savedProjectPlan: SavedProjectPlanTarget;
};

const MODE_KEY = "openchamber:plan:md-viewer-mode";
const WATCHED_PLAN_POLL_MS = 30_000;

const planKey = (target: SavedProjectPlanTarget) => JSON.stringify(["saved-plan", getRuntimeKey(), resolveProjectContextId(target.projectRef), target.planId]);

export async function savePlanDocument(target: SavedProjectPlanTarget, text: string): Promise<void> {
  const saved = await useProjectContextStore.getState().savePlan(target.projectRef, target.planId, text);
  if (!saved) throw new Error("Plan save rejected: the plan no longer exists");
}

const pageHidden = () => globalThis.document?.visibilityState === "hidden";

export function SavedPlanView(props: SavedPlanViewProps) {
  const planDocument = signal<PlanDocument>({ status: "loading" });
  const watched = signal(false);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const editorFontSize = select(useUIStore, (state) => state.editorFontSize);
  const menu = PlanActions();
  const pins = useHook(() => useSessionKnowledgePins(props.savedProjectPlan.projectRef));
  const writer = signal<Pick<PlanViewProps, "savePlan">>({});
  let changed: (() => void) | null = null;

  const planLink = memo(() => {
    const { projectRef, planId } = props.savedProjectPlan;
    return track(useProjectContextStore).entries[resolveProjectContextId(projectRef)]?.plans.find((plan) => plan.id === planId);
  });

  effect(() => {
    const target = props.savedProjectPlan;
    const key = planKey(target);
    const runtime = getRuntimeKey();
    let cancelled = false;
    untracked(() => planDocument.set({ status: "loading" }));
    const load = async () => {
      await planSaves.pendingFor(key);
      if (cancelled) return;
      const plan = await fetchProjectPlan(target.projectRef, target.planId);
      if (cancelled || getRuntimeKey() !== runtime) return;
      writer.set({
        savePlan: async (plan, text) => {
          if (getRuntimeKey() === runtime) await savePlanDocument(plan, text);
        },
      });
      planDocument.set(plan ? { status: "ready", key, raw: plan.raw, path: plan.path ?? null } : { status: "error", error: "Plan not found" });
    };
    load().catch((error) => {
      if (!cancelled) planDocument.set({ status: "error", error: error instanceof Error ? error.message : "Plan load failed" });
    });
    return () => { cancelled = true; };
  });

  effect(() => {
    const shown = planDocument();
    const root = props.savedProjectPlan.projectRef.path;
    if (props.visible === false || shown.status !== "ready" || !shown.path) return;
    let stopped = false;
    const watch = watchFileOnScreen(root, shown.path, () => changed?.());
    void watch.watching.then((watching) => { if (!stopped) watched.set(watching); });
    return () => {
      stopped = true;
      watch.stop();
      untracked(() => watched.set(false));
    };
  });

  const togglePin = async (planId: string, pinned: boolean) => {
    if (!await pins().togglePin("plan", planId, pinned)) toast.error(t("rightSidebar.contextNotesTodo.toast.updatePlanFailed"));
  };
  const entryActions = (onDeleted?: () => void): ToolbarAction[] => {
    const plan = planLink();
    if (!plan) return [];
    const pinned = pins().pinnedPlanIds.has(plan.id);
    return [
      {
        id: "pin",
        label: t(pinned ? "rightSidebar.contextNotesTodo.pin.detach" : pins().copyPin ? "rightSidebar.contextNotesTodo.pin.copy" : "rightSidebar.contextNotesTodo.pin.attach"),
        icon: pinned ? "pushpin-2-fill" : "pushpin-2",
        onSelect: () => void togglePin(plan.id, !pinned),
      },
      ...menu.actionsFor(props.savedProjectPlan.projectRef, plan, onDeleted).filter(({ id }) => id !== "move").map((action): ToolbarAction => ({
        id: action.id,
        label: action.label,
        icon: action.id === "open-session" ? "chat-3" : "delete-bin",
        disabled: action.disabled,
        destructive: action.destructive,
        onSelect: action.onSelect,
      })),
    ];
  };
  const documentAssets = memo(() => {
    const shown = planDocument();
    const root = props.savedProjectPlan.projectRef.path;
    if (shown.status !== "ready" || !shown.path) return undefined;
    return {
      filePath: shown.path,
      workspaceRoot: root || null,
      onOpenFile: (path: string) => { if (root) useUIStore.getState().openContextFile(root, path); },
      colorScheme: colorScheme(),
    };
  });

  return (
    <PlanView
      {...props}
      document={planDocument()}
      progress={planLink()?.progress}
      parsePlanMarkdown={parsePlanMarkdown}
      savePlan={writer().savePlan}
      onRegisterOpenPlan={(target, view) => registerOpenPlan(resolveProjectContextId(target.projectRef), target.planId, view)}
      readDocument={async () => pageHidden() ? null : (await fetchProjectPlan(props.savedProjectPlan.projectRef, props.savedProjectPlan.planId))?.raw ?? null}
      subscribeChanges={(onChange) => {
        changed = onChange;
        const release = observeProjectContext(props.savedProjectPlan.projectRef, async () => onChange());
        return () => {
          if (changed === onChange) changed = null;
          release();
        };
      }}
      pollIntervalMs={watched() ? WATCHED_PLAN_POLL_MS : undefined}
      defaultMode={localStorage.getItem(MODE_KEY) === '"edit"' ? "edit" : "preview"}
      onModeChange={(mode) => localStorage.setItem(MODE_KEY, JSON.stringify(mode))}
      entryActions={entryActions}
      parallelRunOff={isMobile()}
      documentAssets={documentAssets()}
      editorFontSize={editorFontSize()}
      comments={InlineCommentsContext() ?? undefined}
    />
  );
}
