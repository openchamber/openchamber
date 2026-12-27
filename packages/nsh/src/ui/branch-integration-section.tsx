import { batch, computed, effect, keymap, Scroll, signal, Text, View, windowSize } from "nsh";
import type { ScrollRef, ViewRef } from "nsh";
import type { CommandRef } from "nsh/base";

import type { BranchIntegrationRemoteBranch, BranchIntegrationTarget } from "@/components/views/git/branchIntegration";
import { rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Command } from "./command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";

type OperationType = "merge" | "rebase";

export interface OperationLogEntry {
  message: string;
  status: "pending" | "running" | "done" | "error";
  timestamp: number;
}

export type BranchIntegrationSectionProps = {
  currentBranch: string | null | undefined;
  localBranches: string[];
  remoteBranches: BranchIntegrationRemoteBranch[];
  onMerge: (target: BranchIntegrationTarget) => void;
  onRebase: (target: BranchIntegrationTarget) => void;
  disabled?: boolean;
  isOperating?: boolean;
  operationLogs?: OperationLogEntry[];
  onOperationComplete?: () => void;
  mode?: "dialog" | "inline" | "bare";
  defaultTargetBranch?: string;
  defaultDialogOpen?: boolean;
  defaultBranchDropdownOpen?: boolean;
  defaultBranchSearch?: string;
  defaultOperation?: OperationType;
  tooltipOpen?: boolean;
  sheet?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const LABEL = "text-[13.5px] leading-[20px]";
const TILE = "rounded-[9px] bg-oc-tile";
const LOG_COLORS = {
  pending: "text-muted-foreground/60",
  running: "text-foreground",
  done: "text-muted-foreground",
  error: "text-destructive",
} satisfies Record<OperationLogEntry["status"], string>;
const OPERATION_ICONS = { merge: "git-merge", rebase: "git-branch" } as const;
const OPERATIONS = ["merge", "rebase"] as const;
const NO_LOGS: OperationLogEntry[] = [];

function localTarget(branch: string): BranchIntegrationTarget {
  return { kind: "local", branch, label: branch };
}

function operationLabel(operation: OperationType) {
  return operation === "merge" ? t("gitView.operation.merge") : t("gitView.operation.rebase");
}

function branchItemID(target: BranchIntegrationTarget) {
  return `${target.kind}-${target.label}`;
}

function OperationLog(props: { entries: OperationLogEntry[]; testID?: string }) {
  const scroller = signal<ScrollRef | undefined>(undefined);
  const height = signal(0);
  effect(() => {
    if (!props.entries.length) return;
    scroller()?.scrollTo({ y: height(), animated: false });
  });

  return (
    <ScrollableOverlay
      frameTestID={props.testID}
      ref={scroller.set}
      outerClass={TILE}
      class="max-h-48"
      fillContainer={false}
      disableHorizontal
    >
      <View class="gap-2 p-3" onLayout={({ bounds }) => height.set(bounds.size.height)}>
        {props.entries.map((log, index) => (
          <View testID={props.testID ? `${props.testID}-${index}` : undefined} class="flex-row items-start gap-2">
            <View class="mt-0.5 shrink-0" accessibilityElementsHidden>
              {log.status === "running" ? <Spinner class="size-3.5 text-primary" /> : null}
              {log.status === "done" ? <Icon name="check" class="size-3.5 text-success" /> : null}
              {log.status === "error" ? <Icon name="close" class="size-3.5 text-destructive" /> : null}
              {log.status === "pending" ? <View class="size-3.5 rounded-full border border-muted-foreground/30" /> : null}
            </View>
            <Text class={`min-w-0 flex-1 ${MICRO} ${LOG_COLORS[log.status]}`}>{log.message}</Text>
          </View>
        ))}
      </View>
    </ScrollableOverlay>
  );
}

export function BranchIntegrationSection(props: BranchIntegrationSectionProps) {
  const mode = () => props.mode ?? "dialog";
  const resolveDefaultBranch = () => {
    const branch = props.defaultTargetBranch;
    if (!branch) return null;
    return props.remoteBranches.find((remote) => remote.label === branch)
      ?? (props.localBranches.includes(branch) ? localTarget(branch) : null);
  };

  const dialogOpen = signal(props.defaultDialogOpen ?? false);
  const operation = signal<OperationType>(props.defaultOperation ?? "merge");
  const selected = signal(mode() !== "dialog" || dialogOpen() ? resolveDefaultBranch() : null);
  const pickerOpen = signal(props.defaultBranchDropdownOpen ?? false);
  const query = signal(pickerOpen() ? props.defaultBranchSearch ?? "" : "");
  const pickerWidth = signal(0);
  const pickerHeight = signal(0);
  const picker = signal<ViewRef | undefined>(undefined);
  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  const disabled = () => props.disabled === true || props.isOperating === true;
  const current = () => props.currentBranch || t("gitView.branch.currentBranchFallback");
  const logs = () => props.operationLogs ?? NO_LOGS;
  const completed = computed(() => logs().length > 0 && logs().every((log) => log.status === "done" || log.status === "error"));
  const failed = computed(() => logs().some((log) => log.status === "error"));
  const locked = () => props.isOperating === true && !completed();
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  effect(() => {
    if (mode() !== "dialog" && !selected()) selected.set(resolveDefaultBranch());
  });

  const setPickerOpen = (open: boolean) => {
    batch(() => {
      pickerOpen.set(open);
      if (!open) query.set("");
    });
  };

  const reset = () => batch(() => {
    selected.set(null);
    operation.set("merge");
    setPickerOpen(false);
    dialogOpen.set(false);
  });

  const openDialog = () => {
    if (disabled()) return;
    batch(() => {
      selected.set(resolveDefaultBranch());
      operation.set("merge");
      setPickerOpen(false);
      dialogOpen.set(true);
    });
  };

  const close = () => {
    if (locked()) return;
    if (completed()) props.onOperationComplete?.();
    reset();
  };

  const confirm = () => {
    const target = selected();
    if (!target || props.isOperating || (mode() !== "dialog" && props.disabled)) return;
    if (operation() === "merge") props.onMerge(target);
    else props.onRebase(target);
  };

  const targets = computed(() => {
    if (!pickerOpen()) return [];
    const local = rankByQuery(props.localBranches.filter((branch) => branch !== props.currentBranch), query(), (branch) => [branch]);
    const remote = rankByQuery(props.remoteBranches, query(), (branch) => [branch.label, branch.branch, branch.remote]);
    return [...local.map(localTarget), ...remote];
  });
  const group = (target: BranchIntegrationTarget) => target.kind === "local"
    ? t("gitView.branch.localBranches")
    : t("gitView.branch.remoteBranches");
  const items = computed(() => targets().map((target) => ({ id: branchItemID(target), label: target.label, group: group(target) })));
  effect(() => {
    if (!pickerOpen()) return;
    const bindings = Object.fromEntries(Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, direction]) => [key, () => {
      const branches = items();
      const index = branches.findIndex((branch) => branch.id === highlighted);
      const next = Math.min(branches.length - 1, Math.max(0, index + (direction === "down" ? 1 : -1)));
      const branch = branches[next];
      if (branch) command?.highlight(branch.id);
    }]));
    return keymap.bind(bindings, { when: "always", forFocus: true, overFocused: true });
  });

  const select = (item: string) => {
    const target = targets().find((branch) => branchItemID(branch) === item);
    if (!target) return;
    batch(() => {
      selected.set(target);
      setPickerOpen(false);
    });
  };
  const dropdownLabel = () => selected()?.label || t("gitView.branch.selectBranch");
  const popupClass = () => {
    const width = pickerWidth();
    return `min-w-0 p-0 overflow-hidden ${width ? `w-[${width}px]` : ""}`;
  };
  const popupHeight = () => {
    const grouped = new Set(items().map((item) => item.group)).size;
    const natural = items().length ? 32 + 38 * grouped + 32 * items().length + Math.max(0, grouped - 1) : 100;
    return Math.min(natural, 384, Math.max(100, pickerHeight() || windowSize().height - 160));
  };
  effect(() => {
    if (!pickerOpen()) return;
    const node = picker();
    const height = windowSize().height;
    let active = true;
    void node?.measure().then((layout) => {
      if (!active || !layout) return;
      const bottom = height - layout.pagePosition.y - layout.bounds.size.height;
      pickerHeight.set(Math.max(bottom, layout.pagePosition.y) - 12);
    });
    return () => { active = false; };
  });

  const renderSummary = (target: BranchIntegrationTarget) => {
    const merge = operation() === "merge";
    return (
      <View testID={id("summary")} class={`${TILE} p-3`}>
        <Text class={`${META} text-muted-foreground`}>
          {merge ? t("gitView.branch.summaryMergePrefix") : t("gitView.branch.summaryRebasePrefix")}{" "}
          <Text class="font-mono text-foreground">{merge ? target.label : current()}</Text>{" "}
          {merge ? t("gitView.branch.summaryMergeInfix") : t("gitView.branch.summaryRebaseInfix")}{" "}
          <Text class="font-mono text-foreground">{merge ? current() : target.label}</Text>
        </Text>
      </View>
    );
  };

  const action = (withIcon: boolean) => (
    <Button
      testID={id("confirm")}
      size="sm"
      accessibilityLabel={operationLabel(operation())}
      disabled={!selected() || (!withIcon && disabled())}
      onPress={confirm}
      class={withIcon ? "gap-1.5 px-2" : undefined}
    >
      {withIcon ? <Icon name={OPERATION_ICONS[operation()]} class="size-4" /> : null}
      <Text>{operationLabel(operation())}</Text>
    </Button>
  );

  const form = () => (
    <View class="gap-4">
      <View class="gap-3">
        <Text testID={id("operation-label")} class={`${META} text-muted-foreground`}>{t("gitView.branch.operation")}</Text>
        <View class="w-full flex-row gap-3">
          {OPERATIONS.map((option) => {
            const active = () => operation() === option;
            const description = () => option === "merge" ? t("gitView.branch.mergeDescription") : t("gitView.branch.rebaseDescription");
            return (
              <View
                testID={id(option)}
                role="button"
                accessibilityLabel={`${operationLabel(option)} ${description()}`}
                onPress={() => operation.set(option)}
                class={`min-w-0 flex-1 basis-0 items-start gap-1 rounded-[9px] p-3 text-start ${
                  active() ? "bg-interactive-selection text-interactive-selection-foreground"
                    : "bg-oc-tile hover:bg-foreground/7 dark:hover:bg-foreground/[0.055]"
                }`}
              >
                <View class="flex-row items-center gap-2">
                  <Icon name={OPERATION_ICONS[option]} class={`size-4 ${active() ? "text-interactive-selection-foreground" : "text-muted-foreground"}`} />
                  <Text testID={id(`${option}-label`)} class={`${LABEL} ${active() ? "text-interactive-selection-foreground" : "text-muted-foreground"}`}>
                    {operationLabel(option)}
                  </Text>
                </View>
                <Text testID={id(`${option}-description`)} class={`${MICRO} text-muted-foreground`}>{description()}</Text>
              </View>
            );
          })}
        </View>
      </View>
      <View class="gap-3" onLayout={({ bounds }) => pickerWidth.set(bounds.size.width)}>
        <Text testID={id("picker-label")} class={`${META} text-muted-foreground`}>
          {operation() === "merge"
            ? t("gitView.branch.branchToMergeInto", { branch: current() })
            : t("gitView.branch.branchToRebaseOnto")}
        </Text>
        <DropdownMenu
          testID={id("dropdown")}
          open={pickerOpen()}
          onOpenChange={setPickerOpen}
          modal={false}
          align="start"
          sideOffset={6}
          contentClass={popupClass()}
          trigger={
            <View
              ref={picker.set}
              testID={id("picker")}
              role="button"
              accessibilityLabel={dropdownLabel()}
              accessibilityState={{ expanded: pickerOpen() }}
              class={`${dropdownTriggerVariants({ size: "default" })} w-full`}
            >
              <DropdownTriggerEdges />
              <Text class={`min-w-0 shrink truncate ${selected() ? "" : "text-muted-foreground"}`}>{dropdownLabel()}</Text>
              <Icon name="arrow-down-s" class="size-4 shrink-0 opacity-60 text-muted-foreground" />
            </View>
          }
        >
          <View style={{ height: popupHeight() }}>
            <Command
              ref={(node) => { command = node; }}
              testID={id("branches")}
              items={items()}
              query={query()}
              onQueryChange={query.set}
              onSelect={select}
              onHighlightChange={(item) => { highlighted = item; }}
              onCancel={() => setPickerOpen(false)}
              shouldFilter={false}
              autoFocus
              placeholder={t("gitView.branch.searchPlaceholder")}
              accessibilityLabel={t("gitView.branch.searchPlaceholder")}
              empty={t("gitView.branch.empty")}
              renderItem={(item) => <Text class={`min-w-0 truncate ${LABEL} text-foreground`}>{item.label}</Text>}
            />
          </View>
        </DropdownMenu>
      </View>
      {(() => {
        const target = selected();
        return target ? renderSummary(target) : null;
      })()}
      {mode() === "dialog" ? (
        <DialogFooter class="gap-2 pt-1">
          <Button testID={id("cancel")} variant="ghost" size="sm" label={t("gitView.common.cancel")} onPress={reset} />
          {action(true)}
        </DialogFooter>
      ) : (
        <View class="flex-row items-center justify-between gap-2 pt-1">
          <Button testID={id("reset")} variant="destructive" size="sm" label={t("gitView.common.reset")} disabled={disabled()} onPress={reset} />
          {action(false)}
        </View>
      )}
    </View>
  );

  const completeButton = () => (
    <Button testID={id("complete")} size="sm" label={failed() ? t("gitView.common.close") : t("gitView.common.done")} onPress={close} />
  );
  const body = () => props.isOperating ? (
    <View class="gap-3">
      <OperationLog testID={id("log")} entries={logs()} />
      {completed() ? mode() === "dialog" ? (
        <DialogFooter>{completeButton()}</DialogFooter>
      ) : (
        <View class="flex-row justify-end">{completeButton()}</View>
      ) : null}
    </View>
  ) : form();

  const operationStatus = () => {
    if (completed()) return failed() ? t("gitView.branch.operationFailed") : t("gitView.branch.operationCompleted");
    return operation() === "merge" ? t("gitView.branch.mergingInProgress") : t("gitView.branch.rebasingInProgress");
  };
  const dialogPrefix = () => t("gitView.branch.dialogDescriptionPrefix");

  return () => {
    if (mode() === "bare") return body();
    if (mode() === "inline") return (
      <View class="w-full">
        <View class="gap-1 border-b border-oc-edge-muted py-3">
          <Text testID={id("title")} class="text-[14px] leading-[20px] font-semibold text-foreground">{t("gitView.branch.updateTitle")}</Text>
          <Text testID={id("description")} class={`${MICRO} leading-[18px] text-muted-foreground`}>
            {t("gitView.branch.updateDescriptionPrefix")}{" "}<Text class="font-mono text-foreground">{current()}</Text>.
          </Text>
        </View>
        <View class="pt-3">{body()}</View>
      </View>
    );
    return (
      <>
        <View class="self-start" accessibilityElementsHidden={dialogOpen()}>
          <Tooltip
            open={dialogOpen() ? false : props.tooltipOpen}
            disabled={disabled()}
            testID={id("tooltip")}
            sideOffset={8}
            content={<Text>{t("gitView.branch.mergeRebaseTooltip")}</Text>}
          >
            <Button
              testID={id("trigger")}
              variant="outline"
              size="sm"
              class="gap-1.5 px-2"
              accessibilityLabel={t("gitView.branch.mergeRebase")}
              disabled={disabled()}
              onPress={openDialog}
            >
              {props.isOperating ? <Spinner class="size-4" /> : <Icon name="git-merge" class="size-4" />}
              <Text>{t("gitView.branch.mergeRebase")}</Text>
            </Button>
          </Tooltip>
        </View>
        <Dialog open={dialogOpen()} onOpenChange={(open) => { if (!open) close(); }}>
          <DialogContent
            ownScroll
            testID={id("dialog")}
            class="max-w-md"
            sheet={props.sheet}
            closeOnEscape={!locked() && !pickerOpen()}
            closeOnBackdropPress={!locked()}
            showCloseButton={false}
            accessibilityDescription={props.isOperating ? operationStatus() : `${dialogPrefix()} ${current()}.`}
          >
            <Scroll class="min-h-0 shrink" scrollbar={false}>
              <View class="gap-4">
                <DialogHeader>
                  <DialogTitle testID={id("title")}>{t("gitView.branch.updateTitle")}</DialogTitle>
                  {props.isOperating ? <DialogDescription testID={id("description")}>{operationStatus()}</DialogDescription> : (
                    <Text testID={id("description")} class={`${META} text-muted-foreground text-center sm:text-start`}>
                      {dialogPrefix()}{" "}<Text class="font-mono text-foreground">{current()}</Text>.
                    </Text>
                  )}
                </DialogHeader>
                {body()}
              </View>
            </Scroll>
            <View
              testID={id("close")}
              role="button"
              accessibilityLabel={t("dialog.common.actions.close")}
              onPress={close}
              class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground"
            >
              <Icon name="close" class="size-4" />
            </View>
          </DialogContent>
        </Dialog>
      </>
    );
  };
}
