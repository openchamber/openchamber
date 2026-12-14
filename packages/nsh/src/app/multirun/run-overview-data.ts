import { useEffect, useMemo, useState } from "react";

import type { LaneBlockingState } from "@/lib/multirun/laneStatus";
import type { MultiRunSummary } from "@/lib/multirun/runs";
import type { LaneSummaryInput } from "@/lib/multirun/useLaneSummaries";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { translate } from "../../lib/i18n";
import type { ModelSelectionWithId } from "../../ui/model-multi-select";
import type { RunOverviewData } from "../../ui/run-overview";
import type { MultirunModules } from "./modules";

type Translate = Parameters<MultirunModules["refuseSpaceModel"]>[0];

function useVariantPrompts(
  modules: MultirunModules,
  run: MultiRunSummary | null,
  sessionById: ReadonlyMap<string, Session>,
): ReadonlyMap<string, string> {
  const [prompts, setPrompts] = useState<ReadonlyMap<string, string>>(new Map());
  const firstLaneByVariant = useMemo(() => {
    const map = new Map<string, string>();
    for (const lane of run?.lanes ?? []) {
      const variant = modules.multiRunVariantLabel(lane.identity.runGroup);
      if (!map.has(variant)) map.set(variant, lane.sessionId);
    }
    return map;
  }, [modules, run?.lanes]);
  useEffect(() => {
    let cancelled = false;
    for (const [variant, sessionId] of firstLaneByVariant) {
      const session = sessionById.get(sessionId);
      if (!session || prompts.has(variant)) continue;
      modules.loadLaneFirstPrompt(sessionId, session.directory).then((prompt) => {
        if (cancelled || !prompt?.text) return;
        setPrompts((current) => new Map(current).set(variant, prompt.text));
      }, () => undefined);
    }
    return () => {
      cancelled = true;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- as RunOverview.tsx: a variant's prompt is read once per lane set
  }, [firstLaneByVariant]);
  return prompts;
}

export function useRunOverviewData(runKey: string | null, modules: MultirunModules): RunOverviewData {
  const { run, sessionById } = modules.useMultiRun(runKey);
  const { keepRunMember, addLaneToRun } = modules;
  const currentProviderId = useConfigStore((state) => state.currentProviderId);
  const currentModelId = useConfigStore((state) => state.currentModelId);
  const projects = useProjectsStore((state) => state.projects);
  const activeSessionIds = modules.useGlobalSessionStatusStore((state) => state.activeSessionIds);
  const blockingBySession = modules.useGlobalBlockingRequestsStore((state) => state.bySession);
  const globalSessionById = useGlobalSessionsStore((state) => state.entityById);

  const projectRoots = useMemo(
    () => new Set(projects.map((project) => normalizePath(project.path)).filter((path): path is string => Boolean(path))),
    [projects],
  );
  const members = useMemo<LaneSummaryInput[]>(() => (run?.memberIds ?? []).map((sessionId) => {
    const session = sessionById.get(sessionId);
    const directory = normalizePath(session?.directory);
    return {
      sessionId,
      session,
      worktreePath: directory && !projectRoots.has(directory) && !modules.traitsOf(directory).isolated ? directory : null,
    };
  }), [modules, projectRoots, run?.memberIds, sessionById]);
  const runDirectory = members.find((member) => member.session?.directory)?.session?.directory ?? null;
  const spaceTarget = useMemo(() => ({ requestId: null, directory: runDirectory }), [runDirectory]);
  const offer = modules.useSpaceModelOffer(spaceTarget);
  const spaceCatalog = modules.useRemoteCatalogDirectory(runDirectory);
  const spaceProviders = useConfigStore((state) => selectProvidersForDirectory(state, spaceCatalog));
  const summaries = modules.useLaneSummaries(members, activeSessionIds);
  const variantPrompts = useVariantPrompts(modules, run, sessionById);
  const worktreeById = useMemo(() => new Map(members.map((member) => [member.sessionId, member.worktreePath])), [members]);

  const defaultJudge = useMemo<ModelSelectionWithId | null>(() => {
    const auto = run?.autoFusion;
    const providerID = auto?.providerID ?? currentProviderId;
    const modelID = auto?.modelID ?? currentModelId;
    const usable = modules.spaceOfferAllows(offer, providerID) ? null : modules.modelForSpaceOffer(offer, spaceProviders);
    if (usable) return { providerID: usable.providerId, modelID: usable.modelId, instanceId: "" };
    if (providerID && modelID) return { providerID, modelID, variant: auto?.variant, instanceId: "" };
    return null;
  }, [currentModelId, currentProviderId, modules, offer, run?.autoFusion, spaceProviders]);

  return useMemo<RunOverviewData>(() => {
    const autoFusionHere = Boolean(run && run.autoFusion?.launcherId === modules.RUN_LAUNCHER_ID && run.fusions.length === 0);
    const blockingOf = (sessionId: string): LaneBlockingState => {
      const pending = blockingBySession.get(sessionId);
      return pending?.permissions.length ? "permission" : pending?.forms.length || pending?.pages.length ? "question" : null;
    };
    const requireRun = (): MultiRunSummary => {
      if (!run) throw new Error("The run is no longer available");
      return run;
    };
    return {
      run,
      sessionById,
      activeSessionIds,
      blockingOf,
      summaries,
      variantPrompts,
      worktreeOf: (sessionId) => worktreeById.get(sessionId) ?? null,
      unread: (sessionId) => modules.isSessionUnread(globalSessionById.get(sessionId)),
      variantLabel: modules.multiRunVariantLabel,
      fusionMode: modules.fusionModeFor,
      autoFusionHere,
      autoFusionModelName: autoFusionHere && run?.autoFusion ? modules.resolveFusionJudge(run.autoFusion).modelName ?? null : null,
      defaultJudge,
      spaceTarget,
      // SAFETY: packages/ui's Translate is useI18n's `t`; NSH's `translate` takes the same keys and params.
      refuseModel: (providerID) => modules.refuseSpaceModel(translate as Translate, spaceTarget, providerID),
      keep: keepRunMember ? (sessionId) => keepRunMember(requireRun(), sessionId, sessionById) : undefined,
      fuse: async (sourceIds, judge) => {
        await modules.startRunFusion({ run: requireRun(), sourceIds, judge: modules.resolveFusionJudge(judge), sessionById });
      },
      isNoOutputsError: (error) => error instanceof modules.NoFusionOutputsError,
      addLane: addLaneToRun ? async (model, runGroup) => {
        await addLaneToRun({ run: requireRun(), runGroup, model, sessionById });
      } : undefined,
      rename: (title) => modules.renameRun(requireRun(), title, sessionById),
      detach: async (sessionId) => {
        const session = sessionById.get(sessionId);
        if (session) await modules.detachFromRun(session, requireRun().title);
      },
      archiveMember: (sessionId) => useSessionUIStore.getState().archiveSessions([sessionId]),
      archive: () => modules.archiveRun(requireRun()),
    };
  }, [
    activeSessionIds, blockingBySession, defaultJudge, globalSessionById, modules, run, sessionById,
    spaceTarget, summaries, variantPrompts, worktreeById,
  ]);
}
