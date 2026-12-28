import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { hasRunningGoal, LANE_STATUS_COUNT_KEYS, LANE_STATUS_ORDER, resolveLaneStatus } from "@/lib/multirun/laneStatus";
import type { LaneBlockingState, LaneStatus } from "@/lib/multirun/laneStatus";
import type { FusionMode } from "@/lib/multirun/fusion";
import type { KeepRunResult } from "@/lib/multirun/keep";
import type { MultiRunMember, MultiRunSummary } from "@/lib/multirun/runs";
import type { LaneDiffStat } from "@/lib/multirun/laneData";
import type { LaneSummary } from "@/lib/multirun/useLaneSummaries";
import type { Session } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { FusionIcon } from "./fusion-icon";
import { Icon } from "./icon";
import { Input, InputEscapeAction } from "./input/input";
import { LaneStatusIcon } from "./lane-status-icon";
import { ModelEffortMenu } from "./model-effort-menu";
import { generateInstanceId, ModelMultiSelect } from "./model-multi-select";
import type { ModelSelectionWithId } from "./model-multi-select";
import { AgentSelector } from "./multirun-agent-selector";
import { ProviderLogo } from "./provider-logo";
import { rowTooltip } from "./row-tooltip";
import { RunLaneCard } from "./run-lane-card";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";

export type RunFusionJudge = { providerID: string; modelID: string; variant?: string; agent?: string };

export type RunOverviewData = {
  run: MultiRunSummary | null;
  sessionById: ReadonlyMap<string, Session>;
  activeSessionIds: ReadonlySet<string>;
  blockingOf: (sessionId: string) => LaneBlockingState;
  summaries: ReadonlyMap<string, LaneSummary>;
  variantPrompts: ReadonlyMap<string, string>;
  worktreeOf: (sessionId: string) => string | null;
  unread: (sessionId: string) => boolean;
  variantLabel: (runGroup: string | undefined) => string;
  fusionMode: (sources: ReadonlyArray<{ hasWorktree: boolean; diff: LaneDiffStat | null }>) => FusionMode;
  autoFusionHere: boolean;
  autoFusionModelName: string | null;
  defaultJudge: ModelSelectionWithId | null;
  spaceTarget: { requestId: string | null; directory: string | null };
  refuseModel: (providerID: string) => boolean;
  keep?: (sessionId: string) => Promise<KeepRunResult>;
  fuse: (sourceIds: string[], judge: RunFusionJudge) => Promise<void>;
  isNoOutputsError: (error: Error) => boolean;
  addLane?: (model: ModelSelectionWithId, runGroup: string | undefined) => Promise<void>;
  rename: (title: string) => Promise<readonly string[]>;
  detach: (sessionId: string) => Promise<void>;
  archiveMember: (sessionId: string) => Promise<{ failedIds: readonly string[] }>;
  archive: () => Promise<{ failedIds: readonly string[] }>;
};

export type RunOverviewProps = {
  data?: (runKey: string) => RunOverviewData;
  testID?: string;
};

type BarMode =
  | { kind: "idle" }
  | { kind: "keep"; sessionId: string }
  | { kind: "fuse"; excluded: ReadonlySet<string> };

type BusyAction = "keep" | "fuse" | "ask" | "archive" | "member" | null;

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const UI_LABEL = "text-[13.5px] leading-[20px]";
const CARD_MIN_WIDTH = 280;
const CARD_GAP = 10;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

type Providers = ReturnType<typeof useConfigStore.getState>["providers"];

const modelLabelFor = (member: MultiRunMember, providers: Providers): string => {
  const provider = providers.find((entry) => entry.id === member.identity.providerID);
  const name = provider?.models.find((entry) => entry.id === member.identity.modelID)?.name || member.identity.modelID;
  return member.identity.index && member.identity.index > 1 ? `${name} #${member.identity.index}` : name;
};

function PromptCaption(props: { prompt: string; expanded: boolean; onToggle: () => void; testID?: string }) {
  const lineWidth = signal(0);
  const fullWidth = signal(0);
  const overflows = () => lineWidth() > 0 && fullWidth() > lineWidth() + 1;
  const expandable = () => overflows() || props.expanded || props.prompt.includes("\n");
  return (
    <View testID={props.testID} class="min-w-0 flex-1 flex-row items-start gap-1">
      {() =>
        props.expanded ? (
          <ScrollableOverlay outerClass="max-h-64 min-w-0 flex-1 rounded-md bg-surface-muted" class="px-2 py-1.5" disableHorizontal>
            <Text class={cx("whitespace-pre-wrap text-foreground", META)}>{props.prompt}</Text>
          </ScrollableOverlay>
        ) : (
          <View class="relative min-w-0 flex-1 overflow-hidden" onLayout={({ bounds }) => lineWidth.set(bounds.size.width)}>
            <Text
              accessibilityElementsHidden
              class={cx("pointer-events-none absolute start-0 top-0 whitespace-nowrap opacity-0", META)}
              onLayout={({ bounds }) => fullWidth.set(bounds.size.width)}
            >
              {props.prompt}
            </Text>
            <Text class={cx("truncate text-muted-foreground", META)}>{props.prompt}</Text>
          </View>
        )
      }
      {expandable() ? (
        <View
          testID={part(props.testID, "toggle")}
          role="button"
          accessibilityState={{ expanded: props.expanded }}
          onPress={props.onToggle}
          class={cx("shrink-0 flex-row items-center gap-0.5 rounded px-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", META)}
        >
          <Text>{props.expanded ? t("multirun.overview.prompt.collapse") : t("multirun.overview.prompt.expand")}</Text>
          <Icon name={props.expanded ? "arrow-up-s" : "arrow-down-s"} class="size-3.5" />
        </View>
      ) : null}
    </View>
  );
}

function CardGrid(props: { mobile: boolean; cards: JSX.Element[]; testID?: string }) {
  const width = signal(0);
  const columns = () => (props.mobile ? 1 : Math.max(1, Math.floor((width() + CARD_GAP) / (CARD_MIN_WIDTH + CARD_GAP))));
  return (
    <View testID={props.testID} class="gap-2.5" onLayout={({ bounds }) => width.set(bounds.size.width)}>
      {() => {
        const count = columns();
        const rows: JSX.Element[][] = [];
        props.cards.forEach((card, index) => {
          if (index % count === 0) rows.push([]);
          rows[rows.length - 1]?.push(card);
        });
        return rows.map((row) => (
          <View class="flex-row gap-2.5">
            {row.map((card) => <View class="min-w-0 flex-1 basis-0">{card}</View>)}
            {Array.from({ length: count - row.length }, () => <View class="min-w-0 flex-1 basis-0" />)}
          </View>
        ));
      }}
    </View>
  );
}

function RunOverviewContent(props: { runKey: string; data: RunOverviewData; testID?: string }) {
  const data = () => props.data;
  const providers = select(useConfigStore, (state) => state.providers);
  const currentAgentName = select(useConfigStore, (state) => state.currentAgentName);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const bar = signal<BarMode>({ kind: "idle" });
  const busyAction = signal<BusyAction>(null);
  const judge = signal<ModelSelectionWithId[]>([]);
  const judgeAgent = signal(untracked(currentAgentName) ?? "");
  const renaming = signal<string | null>(null);
  const expandedPrompts = signal<ReadonlySet<string>>(new Set());
  const pendingModel = signal<{ runGroup: string | undefined; model: ModelSelectionWithId } | null>(null);
  const isRenaming = computed(() => renaming() !== null);

  effect(() => {
    if (judge().length > 0) return;
    const fallback = data().defaultJudge;
    if (fallback) untracked(() => judge.set([{ ...fallback, instanceId: fallback.instanceId || generateInstanceId() }]));
  });

  let seenFusions: ReadonlySet<string> | null = null;
  const fusionIds = computed(() => data().run?.fusions.map((fusion) => fusion.sessionId).join("\n") ?? null);
  effect(() => {
    const joined = fusionIds();
    if (joined === null) return;
    const ids = new Set(joined ? joined.split("\n") : []);
    const seen = seenFusions;
    seenFusions = ids;
    if (!seen) return;
    const started = [...ids].find((id) => !seen.has(id));
    untracked(() => {
      if (!started || useUIStore.getState().runOverviewKey !== props.runKey) return;
      useUIStore.getState().closeMainSurfaces();
      useSessionUIStore.getState().setCurrentSession(started, data().sessionById.get(started)?.directory ?? null);
    });
  });

  const openChat = (sessionId: string) => {
    const session = data().sessionById.get(sessionId);
    useUIStore.getState().closeMainSurfaces();
    useSessionUIStore.getState().setCurrentSession(sessionId, session?.directory ?? null);
  };
  const openDiff = (sessionId: string) => {
    const directory = data().worktreeOf(sessionId);
    openChat(sessionId);
    if (directory) useUIStore.getState().openContextPanelTab(directory, { mode: "diff" });
  };

  return () => {
    const current = data();
    const run = current.run;
    if (!run) {
      return (
        <View testID={part(props.testID, "missing")} class={cx("h-full items-center justify-center gap-3 p-8 text-muted-foreground", META)}>
          <Text class="text-center">{t("multirun.overview.missing")}</Text>
          <Button variant="outline" size="sm" onPress={() => useUIStore.getState().closeMainSurfaces()} label={t("header.mainSurface.backToChat")} />
        </View>
      );
    }
    const mobile = isMobile();
    const laneIds = run.lanes.map((lane) => lane.sessionId);
    const finishedLaneIds = laneIds.filter((id) => (
      !current.activeSessionIds.has(id) && current.sessionById.get(id)?.time.idle && !hasRunningGoal(current.sessionById.get(id))
    ));
    const busyLaneCount = laneIds.filter((id) => current.activeSessionIds.has(id) || hasRunningGoal(current.sessionById.get(id))).length;
    const isolated = run.lanes.some((lane) => current.worktreeOf(lane.sessionId));
    const memberById = new Map([...run.lanes, ...run.fusions].map((member) => [member.sessionId, member]));
    const nameOf = (sessionId: string): string => {
      const member = memberById.get(sessionId);
      return member ? modelLabelFor(member, providers()) : "";
    };
    const statusOf = (sessionId: string): LaneStatus | null => {
      const session = current.sessionById.get(sessionId);
      if (!session) return null;
      return resolveLaneStatus({
        session,
        busy: current.activeSessionIds.has(sessionId),
        blocking: current.blockingOf(sessionId),
        reply: current.summaries.get(sessionId)?.reply,
      });
    };
    const laneStatusCounts = new Map<LaneStatus, number>();
    for (const id of laneIds) {
      const status = statusOf(id);
      if (status) laneStatusCounts.set(status, (laneStatusCounts.get(status) ?? 0) + 1);
    }
    const waitingLaneCount = (laneStatusCounts.get("permission") ?? 0) + (laneStatusCounts.get("question") ?? 0);
    const mode = bar();
    const fuseSources = mode.kind === "fuse" ? finishedLaneIds.filter((id) => !mode.excluded.has(id)) : [];
    const fuseMode = current.fusionMode(fuseSources.map((id) => {
      const diff = current.summaries.get(id)?.diff;
      return { hasWorktree: Boolean(current.worktreeOf(id)), diff: diff?.state === "ready" ? diff.stat : null };
    }));

    const toggleFuseSource = (sessionId: string) => {
      const now = bar();
      if (now.kind !== "fuse" || !finishedLaneIds.includes(sessionId)) return;
      const excluded = new Set(now.excluded);
      if (excluded.has(sessionId)) excluded.delete(sessionId);
      else excluded.add(sessionId);
      bar.set({ kind: "fuse", excluded });
    };

    const handleKeep = async (sessionId: string) => {
      busyAction.set("keep");
      try {
        const keptLabel = nameOf(sessionId);
        const keep = current.keep;
        if (!keep) return;
        const result = await keep(sessionId);
        const failed = result.failures.length;
        if (failed > 0) {
          toast.error(failed === 1
            ? translate("multirun.overview.keep.partialSingle", { name: keptLabel, count: failed })
            : t("multirun.overview.keep.partialPlural", { name: keptLabel, count: failed }));
        }
        const [onlyInUse, ...moreInUse] = result.inUseIds;
        if (onlyInUse && moreInUse.length === 0) {
          toast.info(t("multirun.overview.keep.inUseSingle", { name: keptLabel, other: nameOf(onlyInUse) }));
        } else if (onlyInUse) {
          toast.info(t("multirun.overview.keep.inUsePlural", { name: keptLabel, count: result.inUseIds.length }));
        }
        if (failed === 0 && !onlyInUse) toast.success(t("multirun.overview.keep.done", { name: keptLabel }));
        openChat(sessionId);
      } catch {
        toast.error(t("multirun.overview.keep.failed"));
      } finally {
        busyAction.set(null);
        bar.set({ kind: "idle" });
      }
    };

    const handleFuse = async () => {
      const selection = judge()[0];
      if (!selection || fuseSources.length < 2 || current.refuseModel(selection.providerID)) return;
      busyAction.set("fuse");
      try {
        await current.fuse(fuseSources, {
          providerID: selection.providerID,
          modelID: selection.modelID,
          variant: selection.variant,
          agent: judgeAgent() || undefined,
        });
        bar.set({ kind: "idle" });
      } catch (error) {
        toast.error(error instanceof Error && current.isNoOutputsError(error) ? t("multirun.fusion.toast.noOutputs") : t("multirun.fusion.toast.failed"));
      } finally {
        busyAction.set(null);
      }
    };

    const handleAddModel = async (model: ModelSelectionWithId, runGroup: string | undefined) => {
      busyAction.set("ask");
      try {
        await current.addLane?.(model, runGroup);
      } catch {
        toast.error(t("multirun.overview.ask.failed"));
      } finally {
        busyAction.set(null);
      }
    };

    const handleRename = async (title: string) => {
      renaming.set(null);
      if (!title.trim() || title.trim() === run.title) return;
      const failed = await current.rename(title);
      if (failed.length > 0) toast.error(t("multirun.overview.rename.failed"));
    };

    const handleDetach = async (sessionId: string) => {
      if (!current.sessionById.get(sessionId)) return;
      busyAction.set("member");
      try {
        await current.detach(sessionId);
        toast.success(t("multirun.overview.card.detachDone", { name: nameOf(sessionId) }));
      } catch {
        toast.error(t("multirun.overview.card.detachFailed"));
      } finally {
        busyAction.set(null);
      }
    };

    const handleArchiveMember = async (sessionId: string) => {
      busyAction.set("member");
      try {
        const result = await current.archiveMember(sessionId);
        if (result.failedIds.length > 0) toast.error(t("multirun.overview.archive.failed"));
      } finally {
        busyAction.set(null);
      }
    };

    const handleArchive = async () => {
      busyAction.set("archive");
      try {
        const result = await current.archive();
        if (result.failedIds.length > 0) toast.error(t("multirun.overview.archive.failed"));
        else useUIStore.getState().closeMainSurfaces();
      } finally {
        busyAction.set(null);
      }
    };

    const renderCard = (member: MultiRunMember): JSX.Element => {
      const session = current.sessionById.get(member.sessionId);
      if (!session) return null;
      const isFusion = member.identity.role === "fusion";
      const finished = finishedLaneIds.includes(member.sessionId);
      const worktree = Boolean(current.worktreeOf(member.sessionId));
      return (
        <RunLaneCard
          testID={part(props.testID, `card-${member.sessionId}`)}
          session={session}
          providerID={member.identity.providerID}
          modelLabel={modelLabelFor(member, providers())}
          variantLabel={!isFusion && run.variants.length > 1 ? current.variantLabel(member.identity.runGroup) : null}
          isFusion={isFusion}
          busy={current.activeSessionIds.has(member.sessionId)}
          status={statusOf(member.sessionId) ?? "notStarted"}
          unread={current.unread(member.sessionId)}
          summary={current.summaries.get(member.sessionId)}
          fuseSource={mode.kind === "fuse" && !isFusion ? { checked: finished && !mode.excluded.has(member.sessionId), selectable: finished } : null}
          hasWorktree={worktree}
          onToggleFuseSource={() => toggleFuseSource(member.sessionId)}
          onKeep={current.keep && isolated && finished && mode.kind === "idle" && (isFusion ? worktree : true)
            ? () => bar.set({ kind: "keep", sessionId: member.sessionId })
            : undefined}
          onDetach={() => void handleDetach(member.sessionId)}
          onArchive={() => void handleArchiveMember(member.sessionId)}
          actionsDisabled={busyAction() !== null || mode.kind !== "idle"}
          onOpenChat={() => openChat(member.sessionId)}
          onOpenDiff={() => openDiff(member.sessionId)}
        />
      );
    };

    const renderAddModel = (runGroup: string | undefined) => {
      if (!current.addLane) return null;
      const pendingEntry = pendingModel();
      const pending = pendingEntry && pendingEntry.runGroup === runGroup ? pendingEntry.model : null;
      if (pending) {
        return (
          <View class="flex-row flex-wrap items-center gap-1.5">
            <View class={cx("h-8 flex-row items-center gap-1.5 rounded-[9px] border border-border px-2.5 text-foreground", META)}>
              <ProviderLogo providerId={pending.providerID} class="size-3.5" />
              <Text>{pending.displayName || pending.modelID}</Text>
            </View>
            <ModelEffortMenu
              appearance="trigger"
              providerID={pending.providerID}
              modelID={pending.modelID}
              variant={pending.variant}
              onChange={(variant: string | undefined) => pendingModel.set({ runGroup, model: { ...pending, variant } })}
            />
            <Button
              testID={part(props.testID, "add-confirm")}
              size="sm"
              disabled={busyAction() !== null}
              onPress={() => {
                pendingModel.set(null);
                void handleAddModel(pending, runGroup);
              }}
              label={t("multirun.overview.addModel.confirm")}
            />
            <Button variant="ghost" size="icon" class="size-8" accessibilityLabel={t("multirun.overview.cancel")} onPress={() => pendingModel.set(null)}>
              <Icon name="close" class="size-3.5" />
            </Button>
          </View>
        );
      }
      return (
        <View tooltip={rowTooltip(t("multirun.overview.addModel.hint"))}>
          <ModelMultiSelect
            selectedModels={[]}
            onAdd={(model: ModelSelectionWithId) => pendingModel.set({ runGroup, model })}
            onRemove={() => undefined}
            maxModels={1}
            showChips={false}
            spaceTarget={current.spaceTarget}
            dropdownSide="bottom"
            portal
            addButtonClassName={cx("h-8 min-h-8 px-2.5", META)}
            addButtonLabel={busyAction() === "ask" ? t("multirun.overview.ask.working") : t("multirun.overview.addModel.action")}
          />
        </View>
      );
    };

    const keepTarget = mode.kind === "keep" ? mode.sessionId : null;
    const othersCount = run.memberIds.length - 1;

    return (
      <View testID={props.testID} class="relative h-full">
        <ScrollableOverlay outerClass="min-h-0 flex-1" class="h-full">
          <View class={cx("mx-auto w-full max-w-5xl pt-5", mobile ? "px-4" : "px-6", mobile && mode.kind === "fuse" ? "pb-56" : "pb-32")}>
            <View class="flex-row items-start gap-2">
              {mobile ? (
                <Button variant="ghost" size="icon" class="-ms-2 shrink-0" accessibilityLabel={t("header.mainSurface.backToChat")} onPress={() => useUIStore.getState().closeMainSurfaces()}>
                  <Icon name="arrow-left" class="size-[18px]" />
                </Button>
              ) : null}
              <View class="min-w-0 flex-1">
                {isRenaming() ? (
                  <InputEscapeAction.Provider value={() => renaming.set(null)}>
                    <Input
                      testID={part(props.testID, "rename")}
                      bare
                      value={renaming() ?? ""}
                      autoFocus
                      onChange={(value) => renaming.set(value)}
                      onSubmit={(value) => void handleRename(value)}
                      onBlur={() => {
                        const pending = renaming();
                        if (pending !== null) void handleRename(pending);
                      }}
                      label={t("multirun.overview.rename.aria")}
                      class="h-auto w-full rounded-md border border-border px-1.5 py-0.5 focus-within:ring-2 focus-within:ring-ring"
                      inputClass="h-[1.5rem] text-[16px] leading-[24px]"
                    />
                  </InputEscapeAction.Provider>
                ) : (
                  <View
                    testID={part(props.testID, "title")}
                    role="button"
                    tooltip={rowTooltip(t("multirun.overview.rename.aria"))}
                    onPress={() => renaming.set(run.title)}
                    class="max-w-full self-start"
                  >
                    <Text class="truncate text-start text-[16px] leading-[24px] text-foreground decoration-dotted underline-offset-4 hover:underline">{run.title}</Text>
                  </View>
                )}
                <View testID={part(props.testID, "meta")} class={cx("mt-1 flex-row flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground", META)}>
                  <Text>
                    {run.lanes.length === 1
                      ? t("multirun.overview.meta.runsSingle", { count: run.lanes.length })
                      : t("multirun.overview.meta.runsPlural", { count: run.lanes.length })}
                    {run.variants.length > 1 ? ` · ${t("multirun.overview.meta.variants", { count: run.variants.length })}` : ""}
                  </Text>
                  <View class="flex-row items-center gap-1">
                    <Icon name="git-branch" class="size-3.5" />
                    <Text>{isolated ? t("multirun.overview.meta.worktrees") : t("multirun.overview.meta.sharedDirectory")}</Text>
                  </View>
                  {LANE_STATUS_ORDER.map((status) => {
                    const count = laneStatusCounts.get(status) ?? 0;
                    if (count === 0) return null;
                    return (
                      <View testID={part(props.testID, `count-${status}`)} class="flex-row items-center gap-1">
                        <LaneStatusIcon status={status} />
                        <Text>{translate(LANE_STATUS_COUNT_KEYS[status], { count })}</Text>
                      </View>
                    );
                  })}
                  {current.autoFusionHere && run.autoFusion ? (
                    <View class="flex-row items-center gap-1 text-foreground">
                      <FusionIcon class="size-3.5 text-primary-base" />
                      <Text>{t("multirun.overview.meta.autoFusion", { model: current.autoFusionModelName ?? run.autoFusion.modelID })}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
              {!mobile && run.variants.length === 1 ? renderAddModel(run.variants[0]) : null}
              <Button
                testID={part(props.testID, "archive")}
                variant="ghost"
                size={mobile ? "icon" : "sm"}
                class="shrink-0"
                disabled={busyAction() !== null}
                accessibilityLabel={t("multirun.overview.archive.action")}
                onPress={() => void handleArchive()}
              >
                <Icon name="inbox-archive" class="size-4" />
                {mobile ? null : <Text>{t("multirun.overview.archive.action")}</Text>}
              </Button>
            </View>

            {run.fusions.length > 0 ? (
              <View testID={part(props.testID, "fusions")} class="mt-6">
                <View class={cx("mb-2 flex-row items-center gap-1.5 font-semibold text-foreground", UI_LABEL)}>
                  <FusionIcon class="size-4 text-primary-base" />
                  <Text role="header">{t("multirun.overview.fusedResult")}</Text>
                </View>
                <View class="gap-2.5">{run.fusions.map(renderCard)}</View>
              </View>
            ) : null}

            {run.variants.map((variant) => {
              const label = current.variantLabel(variant);
              const lanes = run.lanes.filter((lane) => lane.identity.runGroup === variant);
              const prompt = current.variantPrompts.get(label);
              return (
                <View testID={part(props.testID, `variant-${label}`)} class="mt-6">
                  <View class="mb-2 min-w-0 flex-row items-start gap-2">
                    {run.variants.length > 1 ? (
                      <View class={cx("shrink-0 rounded border border-border px-1.5 font-semibold text-foreground", META)}><Text>{label}</Text></View>
                    ) : null}
                    {prompt ? (
                      <PromptCaption
                        testID={part(props.testID, `prompt-${label}`)}
                        prompt={prompt}
                        expanded={expandedPrompts().has(label)}
                        onToggle={() => {
                          const next = new Set(expandedPrompts());
                          if (next.has(label)) next.delete(label);
                          else next.add(label);
                          expandedPrompts.set(next);
                        }}
                      />
                    ) : null}
                    {!mobile && run.variants.length > 1 ? <View class="ms-auto shrink-0">{renderAddModel(variant)}</View> : null}
                  </View>
                  <CardGrid mobile={mobile} cards={lanes.map(renderCard)} />
                </View>
              );
            })}
          </View>
        </ScrollableOverlay>

        <View class={cx("pointer-events-none absolute inset-x-0 bottom-4 items-center", mobile ? "px-3" : "px-6")}>
          <View
            testID={part(props.testID, "bar")}
            class={cx("pointer-events-auto w-full max-w-4xl flex-row flex-wrap items-center gap-2 rounded-xl border border-interactive-border-hover bg-surface-elevated px-3 py-2 shadow-lg")}
          >
            {keepTarget ? (
              <>
                <Icon name="git-branch" class="size-4 text-muted-foreground" />
                <Text class={cx("min-w-0 flex-1 text-foreground", META)}>
                  {othersCount === 1
                    ? translate("multirun.overview.keep.confirmSingle", { name: nameOf(keepTarget), count: othersCount })
                    : t("multirun.overview.keep.confirmPlural", { name: nameOf(keepTarget), count: othersCount })}
                </Text>
                <Button testID={part(props.testID, "keep-cancel")} variant="ghost" size="sm" disabled={busyAction() !== null} onPress={() => bar.set({ kind: "idle" })} label={t("multirun.overview.cancel")} />
                <Button
                  testID={part(props.testID, "keep-confirm")}
                  size="sm"
                  disabled={busyAction() !== null}
                  onPress={() => void handleKeep(keepTarget)}
                  label={busyAction() === "keep" ? t("multirun.overview.keep.working") : t("multirun.overview.keep.confirm")}
                />
              </>
            ) : mode.kind === "fuse" ? (
              <>
                <FusionIcon class="size-4 text-primary-base" />
                <Text class={cx("text-foreground", META)}>{t("multirun.overview.fuse.with")}</Text>
                <ModelMultiSelect
                  selectedModels={judge()}
                  onAdd={(model: ModelSelectionWithId) => judge.set([model])}
                  onUpdate={(_: number, model: ModelSelectionWithId) => judge.set([model])}
                  onRemove={() => judge.set([])}
                  maxModels={1}
                  showChips={false}
                  spaceTarget={current.spaceTarget}
                  dropdownSide="top"
                  addButtonLabel={judge()[0] ? (judge()[0]?.displayName || judge()[0]?.modelID) : t("multirun.fusion.model.placeholder")}
                  triggerIcon={judge()[0] ? <ProviderLogo providerId={judge()[0]?.providerID ?? ""} class="me-1 size-3.5" /> : undefined}
                />
                {judge()[0] ? (
                  <ModelEffortMenu
                    appearance="trigger"
                    providerID={judge()[0]?.providerID}
                    modelID={judge()[0]?.modelID}
                    variant={judge()[0]?.variant}
                    onChange={(variant: string | undefined) => judge.set(judge().map((entry) => ({ ...entry, variant })))}
                  />
                ) : null}
                <AgentSelector value={judgeAgent()} onChange={(agent: string) => judgeAgent.set(agent)} className="w-fit" />
                <Text class={cx("text-muted-foreground", MICRO)}>
                  {fuseMode === "code" ? t("multirun.overview.fuse.modeCode") : t("multirun.overview.fuse.modeAnswers")}
                </Text>
                <View class="flex-1" />
                <Text testID={part(props.testID, "fuse-selected")} class={cx("text-muted-foreground", MICRO)}>
                  {t("multirun.overview.fuse.selected", { count: fuseSources.length, total: finishedLaneIds.length })}
                </Text>
                <Button testID={part(props.testID, "fuse-cancel")} variant="ghost" size="sm" disabled={busyAction() !== null} onPress={() => bar.set({ kind: "idle" })} label={t("multirun.overview.cancel")} />
                <Button
                  testID={part(props.testID, "fuse-start")}
                  size="sm"
                  disabled={busyAction() !== null || fuseSources.length < 2 || judge().length === 0}
                  onPress={() => void handleFuse()}
                  label={busyAction() === "fuse" ? t("multirun.fusion.actions.starting") : t("multirun.fusion.actions.start")}
                />
              </>
            ) : (
              <>
                <Text testID={part(props.testID, "bar-status")} class={cx("min-w-0 flex-1 truncate", META, waitingLaneCount > 0 ? "text-foreground" : "text-muted-foreground")}>
                  {waitingLaneCount > 0
                    ? t("multirun.overview.bar.waiting", { count: waitingLaneCount })
                    : busyLaneCount > 0
                      ? t("multirun.overview.meta.progress", { done: laneIds.length - busyLaneCount, total: laneIds.length })
                      : t("multirun.overview.bar.hint")}
                </Text>
                <Button
                  testID={part(props.testID, "fuse")}
                  size="sm"
                  disabled={finishedLaneIds.length < 2 || busyAction() !== null}
                  onPress={() => bar.set({ kind: "fuse", excluded: new Set() })}
                >
                  <FusionIcon class="size-4" />
                  <Text>{t("multirun.overview.bar.fuse")}</Text>
                </Button>
              </>
            )}
          </View>
        </View>
      </View>
    );
  };
}

export function RunOverview(props: RunOverviewProps) {
  const runKey = select(useUIStore, (state) => state.runOverviewKey);
  return () => {
    const key = runKey();
    if (!key || !props.data) return null;
    return untracked(() => {
      const data = props.data;
      if (!data) return null;
      return (
        <View class="absolute inset-0 z-10 bg-background">
          <RunOverviewContent testID={props.testID} runKey={key} data={data(key)} />
        </View>
      );
    });
  };
}
