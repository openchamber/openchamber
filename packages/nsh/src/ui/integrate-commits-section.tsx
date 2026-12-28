import { cleanup, computed, effect, keymap, signal, Text, untracked, View, windowSize } from "nsh";
import type { CommandRef } from "nsh/base";

import type { IntegrateConflict, IntegratePlan, IntegrateResult } from "@/lib/git/integrateWorktreeCommits";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../lib/i18n";
import { captureRuntimeInstance, getRuntimeKey } from "../state/runtime-switch";
import { Button } from "./button";
import { Command } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type PlanRequest = Pick<IntegratePlan, "repoRoot" | "sourceBranch" | "targetBranch">;
type CommitSummary = { sha: string; short: string; subject: string };
type Preview =
  | { kind: "idle" | "loading" }
  | { kind: "ready"; plan: IntegratePlan };

export type IntegrateCommitsSectionProps = {
  repoRoot: string;
  sourceBranch: string;
  worktreeMetadata: WorktreeMetadata;
  localBranches: string[];
  defaultTargetBranch: string;
  openConflicts: readonly IntegrateConflict[];
  onConflict: () => Promise<void>;
  refreshKey?: number;
  onRefresh?: () => void;
  showHeader?: boolean;
  computeIntegratePlan?: (request: PlanRequest) => Promise<IntegratePlan>;
  getGitCommitSummaries?: (directory: string, shas: string[]) => Promise<CommitSummary[]>;
  integrateWorktreeCommits?: (plan: IntegratePlan) => Promise<IntegrateResult>;
  setWorktreeMetadata?: (metadata: WorktreeMetadata) => void;
  integrationInProgress?: boolean;
  defaultBranchDropdownOpen?: boolean;
  showAllCommits?: boolean;
  onShowAllCommitsChange?: (showAll: boolean) => void;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const LABEL = "text-[13.5px] leading-[20px]";

export function IntegrateCommitsSection(props: IntegrateCommitsSectionProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const target = signal(props.defaultTargetBranch);
  const open = signal(props.defaultBranchDropdownOpen ?? false);
  const search = signal("");
  const preview = signal<Preview>({ kind: "idle" });
  const summaries = signal<CommitSummary[]>([]);
  const expanded = signal(false);
  const showAll = () => props.showAllCommits ?? expanded();
  const activeMove = signal<(() => boolean) | null>(null);
  const moving = () => props.integrationInProgress || activeMove()?.() === true;
  const visible = () => Boolean(props.repoRoot && props.sourceBranch);
  const eligible = () => visible() && Boolean(target()) && target() !== "HEAD" && target() !== props.sourceBranch;
  const request = (): PlanRequest => ({ repoRoot: props.repoRoot, sourceBranch: props.sourceBranch, targetBranch: target() });
  const plan = () => {
    const state = preview();
    return state.kind === "ready" ? state.plan : null;
  };
  const commitCount = () => plan()?.commits.length ?? 0;
  const canMove = () => eligible() && !moving() && Boolean(props.integrateWorktreeCommits) && commitCount() > 0
    && !props.openConflicts.some(({ state }) => state.targetBranch === target());

  effect(() => target.set(props.defaultTargetBranch));
  const previewScope = computed(() => ({
    request: request(),
    eligible: eligible(),
    computePlan: props.computeIntegratePlan,
    summaries: props.getGitCommitSummaries,
    refresh: props.refreshKey,
    conflicts: props.openConflicts.length,
    runtime: getRuntimeKey(),
  }));
  effect(() => {
    const scope = previewScope();
    const computePlan = scope.computePlan;
    summaries.set([]);
    expanded.set(false);
    if (!scope.eligible || !computePlan) {
      preview.set({ kind: "idle" });
      return;
    }

    let cancelled = false;
    const isCurrentRuntime = captureRuntimeInstance();
    const isCurrent = () => !cancelled && isCurrentRuntime();
    preview.set({ kind: "loading" });
    void (async () => {
      try {
        const next = await computePlan(scope.request);
        if (!isCurrent()) return;
        preview.set({ kind: "ready", plan: next });
        if (!scope.summaries || next.commits.length === 0) return;
        const parsed = await scope.summaries(scope.request.repoRoot, next.commits.slice(-50).reverse());
        if (!isCurrent()) return;
        summaries.set(parsed);
        expanded.set(false);
      } catch {
        if (isCurrent()) preview.set({ kind: "idle" });
      }
    })();
    return () => { cancelled = true; };
  });

  let mounted = true;
  cleanup(() => { mounted = false; });
  const move = async () => {
    const currentPlan = plan();
    const integrate = props.integrateWorktreeCommits;
    const computePlan = props.computeIntegratePlan;
    if (!canMove() || !currentPlan || !integrate || !computePlan) return;
    const { onRefresh, onConflict } = props;
    const scope = previewScope();
    const isCurrentRuntime = captureRuntimeInstance();
    const ownsPreview = () => mounted && isCurrentRuntime() && previewScope() === scope;
    activeMove.set(isCurrentRuntime);
    try {
      const result = await integrate(currentPlan);
      if (!isCurrentRuntime()) return;
      if (result.kind === "success") {
        toast.success(t("gitView.integrate.commitsMovedToast"), {
          description: t(result.moved === 1
            ? "gitView.integrate.commitsMovedDescriptionSingle"
            : "gitView.integrate.commitsMovedDescriptionPlural", { count: result.moved, branch: currentPlan.targetBranch }),
        });
        const next = await computePlan(currentPlan);
        if (!isCurrentRuntime()) return;
        if (ownsPreview()) preview.set({ kind: "ready", plan: next });
        onRefresh?.();
      } else if (result.kind === "conflict") {
        if (result.reason === "alreadyOpen") toast.message(t("gitView.integrate.conflict.alreadyOpen"));
        else toast.error(t("gitView.integrate.cherryPickConflictToast"), {
          description: t("gitView.integrate.cherryPickConflictDescription"),
        });
        await onConflict();
      } else if (result.kind === "busy") {
        toast.error(t("gitView.integrate.conflict.busy"));
      }
    } catch (error) {
      if (!isCurrentRuntime()) return;
      toast.error(t("gitView.integrate.failedToMoveToast"), {
        description: error instanceof Error ? error.message : String(error),
      });
      if (ownsPreview()) {
        const next = await computePlan(scope.request).catch(() => null);
        if (ownsPreview()) preview.set(next ? { kind: "ready", plan: next } : { kind: "idle" });
      }
    } finally {
      if (mounted && activeMove() === isCurrentRuntime) activeMove.set(null);
    }
  };

  const branches = computed(() => open() ? rankByQuery(props.localBranches, search(), (branch) => [branch]) : []);
  const selectBranch = (branch: string) => {
    if (!open() || !branches().includes(branch)) return;
    target.set(branch);
    props.setWorktreeMetadata?.({ ...props.worktreeMetadata, createdFromBranch: branch });
    open.set(false);
    search.set("");
  };
  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  let releaseBranchKeys: (() => void) | undefined;
  const unbindBranchKeys = () => {
    releaseBranchKeys?.();
    releaseBranchKeys = undefined;
  };
  cleanup(unbindBranchKeys);
  const bindBranchKeys = () => {
    if (releaseBranchKeys) return;
    const bindings = Object.fromEntries(Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, direction]) => [
      key, () => {
        const rows = untracked(branches);
        const index = highlighted === null ? -1 : rows.indexOf(highlighted);
        const next = rows[Math.max(0, Math.min(rows.length - 1, index + (direction === "down" ? 1 : -1)))];
        if (next !== undefined) command?.highlight(next);
      },
    ]));
    releaseBranchKeys = keymap.bind(bindings, { when: "always", forFocus: true, overFocused: true, repeat: true });
  };
  effect(() => {
    if (!open()) {
      unbindBranchKeys();
      highlighted = null;
    }
  });

  const loading = () => preview().kind === "loading";
  const ready = () => !moving() && plan() !== null;
  const targetText = () => t("gitView.integrate.target");
  const searchLabel = () => t("gitView.branch.searchPlaceholder");
  const groupLabel = () => t("gitView.branch.localBranches");
  const shownSummaries = computed(() => {
    const commits = new Set(plan()?.commits);
    return summaries().filter(({ sha }) => commits.has(sha));
  });
  const toggleLabel = () => showAll() ? t("gitView.integrate.showLess") : t("gitView.integrate.showAll");
  const toggle = () => {
    const next = !showAll();
    expanded.set(next);
    props.onShowAllCommitsChange?.(next);
  };

  return () => visible() ? (
    <View testID={props.testID} class="min-w-0 self-stretch rounded-none border-0 bg-transparent antialiased">
      {props.showHeader !== false ? (
        <View class="flex-row items-center justify-between gap-2 border-b border-edge-muted py-3">
          <View class="min-w-0 flex-row items-center gap-2">
            <Icon name="split-cells-horizontal" class="size-4 text-muted-foreground" />
            <Text testID={id("title")} role="header" class="min-w-0 truncate text-[14px] leading-[20px] font-semibold text-foreground">
              {t("gitView.integrate.title")}
            </Text>
            {ready() && commitCount() > 0 ? (
              <Text testID={id("header-count")} class={`min-w-0 truncate text-muted-foreground ${META}`}>{t("gitView.integrate.toMoveCount", { count: commitCount() })}</Text>
            ) : null}
          </View>
          <View class="shrink-0 flex-row items-center">
            {loading() || moving() ? <Icon name="loader-4" class="size-4 animate-spin text-muted-foreground" /> : null}
          </View>
        </View>
      ) : null}

      <View class="flex-col gap-3 py-3">
        <View class="flex-row flex-wrap items-center gap-2">
          <View class="min-w-0 max-w-full">
            <Text testID={id("label")} class={`${LABEL} text-foreground`}>{t("gitView.integrate.moveCommits")}</Text>
            <Text testID={id("route")} class={`${MICRO} truncate text-muted-foreground`}>{`${props.sourceBranch} → ${target()}`}</Text>
          </View>
          <View class="flex-1" />
          <Tooltip sideOffset={8} disabled={open()} triggerClass="min-w-0 max-w-full shrink flex-row" content={<Text>{t("contextTooltips.git.integrateTarget")}</Text>}>
            <DropdownMenu
              open={open()}
              onOpenChange={open.set}
              align="end"
              contentClass="w-72 max-w-full p-0 flex-col overflow-hidden"
              trigger={
                <View
                  testID={id("target")}
                  role="button"
                  accessibilityLabel={`${targetText()} ${target()}`.trim()}
                  accessibilityState={{ expanded: open() }}
                  class={`min-w-0 max-w-full shrink ${dropdownTriggerVariants()}`}
                >
                  <DropdownTriggerEdges />
                  <Text>{targetText()}</Text>
                  <View class="min-w-0 max-w-[160px]"><Text testID={id("target-name")} class="truncate font-mono text-[12px] leading-[16px] text-muted-foreground">
                    {target()}
                  </Text></View>
                  <Icon name="arrow-down-s" class="size-4 text-muted-foreground opacity-60" />
                </View>
              }
            >
              <View onFocusIn={bindBranchKeys} onFocusOut={unbindBranchKeys}>
                <View style={{ height: Math.min(
                  branches().length ? 76 + 30 * branches().length : 144,
                  632,
                  Math.max(144, windowSize().height - 128),
                ) }}>
                  <Command
                    ref={(ref) => { command = ref; }}
                    testID={id("branches")}
                    items={branches().map((branch) => ({ id: branch, label: branch, group: groupLabel() }))}
                    shouldFilter={false}
                    autoFocus
                    query={search()}
                    onQueryChange={search.set}
                    onHighlightChange={(branch) => { highlighted = branch; }}
                    onSelect={selectBranch}
                    onCancel={() => open.set(false)}
                    accessibilityLabel={searchLabel()}
                    placeholder={searchLabel()}
                    empty={t("gitView.branch.empty")}
                    renderItem={(item) => <Text class="min-w-0 truncate">{item.label}</Text>}
                  />
                </View>
                {branches().length ? null : (
                  <View class="absolute inset-x-0 top-[6.25rem] ps-1 pe-2.5 py-1">
                    <Text testID={id(`branches-group-${groupLabel()}`)} class="px-2 py-1.5 text-[16px] leading-[24px] font-medium text-muted-foreground">
                      {groupLabel()}
                    </Text>
                  </View>
                )}
              </View>
            </DropdownMenu>
          </Tooltip>

          {moving() || loading() ? (
            <Button testID={id("move")} size="sm" variant="outline" disabled
              label={moving() ? t("gitView.integrate.moving") : t("gitView.integrate.checking")} />
          ) : ready() ? (
            <Tooltip sideOffset={8} content={<Text>{t("contextTooltips.git.integrateMove")}</Text>}>
              <Button testID={id("move")} size="sm" disabled={!canMove()} label={t("gitView.integrate.move")} onPress={() => void move()} />
            </Tooltip>
          ) : null}
        </View>

        {ready() && commitCount() === 0 ? (
          <Text testID={id("no-commits")} class={`${META} text-muted-foreground`}>{t("gitView.integrate.noCommitsToMove")}</Text>
        ) : null}

        {ready() && commitCount() > 0 ? (
          <View class="gap-2">
            <View class="flex-row items-center justify-between gap-2">
              <Text testID={id("preview-title")} class={`${META} text-foreground`}>
                {t("gitView.integrate.commitsToMove")}<Text class="text-muted-foreground">{` (${commitCount()})`}</Text>
              </Text>
              {shownSummaries().length > 0 && commitCount() > 5 ? (
                <View testID={id("toggle")} role="button" accessibilityLabel={toggleLabel()}
                  onPress={toggle} class={`${MICRO} shrink-0 text-muted-foreground hover:text-foreground`}>
                  <Text>{toggleLabel()}</Text>
                </View>
              ) : null}
            </View>
            <View class="gap-1">
              {(showAll() ? shownSummaries() : shownSummaries().slice(0, 5)).map((commit) => (
                <View testID={id(`commit-${commit.sha}`)} class="min-w-0 flex-row items-baseline gap-2">
                  <Text testID={id(`commit-${commit.sha}-short`)} class="shrink-0 font-mono text-[12px] leading-[16px] text-muted-foreground">{commit.short}</Text>
                  <Text testID={id(`commit-${commit.sha}-subject`)} class={`${META} min-w-0 truncate text-muted-foreground`}>{commit.subject || commit.sha}</Text>
                </View>
              ))}
              {shownSummaries().length === 0 ? (
                <Text testID={id("preview-unavailable")} class={`${META} text-muted-foreground`}>{t("gitView.integrate.previewUnavailable")}</Text>
              ) : null}
              {commitCount() > shownSummaries().length ? (
                <Text testID={id("preview-limit")} class={`${MICRO} text-muted-foreground`}>
                  {t("gitView.integrate.showingFirstCommits", { count: shownSummaries().length })}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  ) : null;
}
