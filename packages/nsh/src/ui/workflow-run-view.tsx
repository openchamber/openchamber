import { Clipboard, computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import type { SessionTitles } from "@/components/chat/workflows/workflowRunLabels";
import type { WorkflowRunAction } from "@/lib/workflows/api";
import { canResumeWorkflowRun, isWorkflowRunOpen, openWorkflowQuestions } from "@/lib/workflows/model";
import type { WorkflowRun, WorkflowRunDetail } from "@/lib/workflows/model";
import { resultCopyText } from "@/lib/workflows/resultModel";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t, template } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { snapshot } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { rowTooltip } from "./row-tooltip";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { toast } from "./toast";
import { toolbarFit } from "./toolbar-fit";
import { WorkflowAgentsView } from "./workflow-agents-view";
import type { WorkflowAgentsHost } from "./workflow-agents-view";
import { WorkflowLiveColumn } from "./workflow-live-column";
import type { WorkflowLiveColumnHost } from "./workflow-live-column";
import { WorkflowResultView } from "./workflow-result-view";
import { WorkflowScriptView } from "./workflow-script-view";
import type { WorkflowScriptViewProps } from "./workflow-script-view";

type Tab = "progress" | "result" | "script";
const FITS = ["full", "compact", "tight", "narrow"] as const;
type ToolbarFit = (typeof FITS)[number];
type RunDetailState = { detail: WorkflowRunDetail | null; failed: boolean };

type RunLook = { icon: IconName; color?: string; labelKey: I18nKey };

const TABS = [
  { id: "progress", icon: "flow-chart", label: "workflows.panel.view.progress", tooltip: "contextTooltips.workspace.workflow.view.agents" },
  { id: "result", icon: "checkbox-circle", label: "workflows.panel.view.result", tooltip: "contextTooltips.workspace.workflow.view.result" },
  { id: "script", icon: "code-sslash", label: "workflows.panel.view.script", tooltip: "contextTooltips.workspace.workflow.view.script" },
] satisfies { id: Tab; icon: IconName; label: I18nKey; tooltip: I18nKey }[];

const LOOKS = {
  "awaiting-approval": { icon: "time", color: "text-status-warning", labelKey: "chat.workflow.state.awaitingApproval" },
  running: { icon: "record-circle", color: "text-status-info", labelKey: "chat.workflow.state.running" },
  waiting: { icon: "question", color: "text-status-warning", labelKey: "chat.workflow.state.waiting" },
  completed: { icon: "checkbox-circle", color: "text-status-success", labelKey: "chat.workflow.state.completed" },
  failed: { icon: "close-circle", color: "text-status-error", labelKey: "chat.workflow.state.failed" },
  stopped: { icon: "stop", labelKey: "chat.workflow.state.stopped" },
  declined: { icon: "close-circle", labelKey: "chat.workflow.state.declined" },
} satisfies Record<WorkflowRun["state"], RunLook>;

const firstTab = (run: WorkflowRun): Tab => run.state === "completed" ? "result" : "progress";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export type WorkflowRunViewProps = {
  run: WorkflowRun;
  directory: string | null;
  savedDirectory: string | null;
  wide: boolean;
  lead?: JSX.Element;
  sessionId: string | null;
  titles: SessionTitles;
  onRunAgain: (run: WorkflowRun, detail: WorkflowRunDetail | null) => void;
  runDetail?: RunDetailState;
  onDetailWanted?: (run: WorkflowRun, savedDirectory: string | null, wanted: boolean) => void;
  workflowRunDetail?: (run: WorkflowRun, scriptDirectory: string | null, wanted: boolean) => RunDetailState;
  agentsViewProps?: WorkflowAgentsHost;
  liveColumnProps?: WorkflowLiveColumnHost;
  highlightLines?: WorkflowScriptViewProps["highlightLines"];
  revealed?: number;
  toolbarFit?: ToolbarFit;
  originLabel?: string;
  createdLabel?: string;
  durationLabel?: string | null;
  sendWorkflowRunAction?: (run: WorkflowRun, action: WorkflowRunAction) => Promise<void>;
  deleteWorkflowRun?: (run: WorkflowRun) => Promise<void>;
  onOpenOwner?: (ownerId: string, runId: string, directory: string) => void;
  testID?: string;
};

const ACTION = {
  approve: { label: "chat.workflow.action.run", tooltip: "contextTooltips.workspace.workflow.approve", icon: "play" },
  decline: { label: "chat.workflow.action.decline", tooltip: "contextTooltips.workspace.workflow.decline", icon: "close" },
  stop: { label: "chat.workflow.action.stop", tooltip: "contextTooltips.workspace.workflow.stop", icon: "stop" },
  resume: { label: "chat.workflow.action.resume", tooltip: "contextTooltips.workspace.workflow.resume", icon: "restart" },
  again: { label: "workflows.panel.run.again", tooltip: "workflows.panel.run.againTooltip", icon: "refresh" },
} satisfies Record<WorkflowRunAction | "again", { label: I18nKey; tooltip: I18nKey; icon: IconName }>;

function WorkflowActionButton(props: { action: WorkflowRunAction | "again"; busy: boolean; showLabel: boolean; onPress: () => void; testID?: string }) {
  return () => {
    const entry = ACTION[props.action];
    const label = template(entry.label);
    return (
      <Tooltip side="bottom" triggerClass="shrink-0" content={<Text>{template(entry.tooltip)}</Text>}>
        <Button testID={props.testID} size="sm" variant={props.action === "approve" ? "default" : "outline"} disabled={props.busy} accessibilityLabel={label} onPress={props.onPress}>
          <Icon name={entry.icon} class="size-3.5" />
          {props.showLabel ? <Text>{label}</Text> : null}
        </Button>
      </Tooltip>
    );
  };
}

export function WorkflowRunView(props: WorkflowRunViewProps) {
  const tab = signal(firstTab(props.run));
  const selected = signal<string | null>(null);
  const pending = signal<WorkflowRun | null>(null);
  let shownReveal = props.revealed;
  let shownRun = props.run.id;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const confirm = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part("confirm"));
  const wanted = () => tab() !== "progress" || !isWorkflowRunOpen(props.run);
  const loaded = useHook(() => props.workflowRunDetail?.(props.run, props.savedDirectory, wanted()) ?? null);
  const runDetail = () => loaded() ?? props.runDetail;
  const detail = () => {
    const state = runDetail();
    return state?.detail?.runId === props.run.id ? state.detail : null;
  };
  effect(() => {
    const run = props.run;
    const revealed = props.revealed;
    if (shownReveal === revealed && shownRun === run.id) return;
    if (shownRun !== run.id) selected.set(null);
    shownRun = run.id;
    shownReveal = revealed;
    tab.set(openWorkflowQuestions(run).length ? "progress" : firstTab(run));
  });
  const detailKey = computed(() => {
    const { id, directory, state, endedAt } = props.run;
    const savedDirectory = props.savedDirectory;
    return JSON.stringify([id, directory, state, endedAt, savedDirectory, wanted()]);
  });
  effect(() => {
    const wantedKey = detailKey();
    const notify = props.onDetailWanted;
    if (wantedKey && notify) untracked(() => {
      const { run, savedDirectory } = props;
      notify(run, savedDirectory, wanted());
    });
  });

  const act = async (run: WorkflowRun, action: WorkflowRunAction) => {
    const send = props.sendWorkflowRunAction;
    if (!send) return;
    pending.set(run);
    try {
      await send(run, action);
    } catch (error) {
      toast.error(t("chat.workflow.actionFailed"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      if (untracked(pending) === run) pending.set(null);
    }
  };

  const deleteRun = async (run: WorkflowRun) => {
    const remove = props.deleteWorkflowRun;
    if (!remove) return;
    const confirmed = await confirm.confirm({
      title: t("workflows.panel.delete.title", { name: run.name }),
      message: t("workflows.panel.delete.message"),
      action: t("workflows.panel.delete.confirm"),
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await remove(run);
    } catch (error) {
      toast.error(t("workflows.panel.delete.failed"), { description: error instanceof Error ? error.message : undefined });
    }
  };

  const copy = async (text: string) => {
    try {
      if (await Clipboard.writeText(text) !== "failed") {
        toast.success(t("workflows.panel.copied"));
        return;
      }
    } catch (error) {
      if (error instanceof Error) {
        toast.error(error.message);
        return;
      }
    }
    toast.error(t("aboutDialog.toast.copyFailed"));
  };

  const name = computed(() => props.run.name);
  const lookKey = computed(() => openWorkflowQuestions(props.run).length > 0 ? "waiting" : props.run.state);
  const isOpen = computed(() => isWorkflowRunOpen(props.run));
  const resumable = computed(() => canResumeWorkflowRun(props.run));
  const live = computed(() => props.wide && (props.run.state === "running" || props.run.state === "waiting"));
  const owner = computed(() => props.run.parentSessionId ?? null);
  const ownerDeleted = computed(() => {
    const id = owner();
    return id ? props.titles(id).deleted : false;
  });
  const ownerLabel = computed(() => {
    const id = owner();
    const info = id ? props.titles(id) : null;
    return info?.deleted ? t("workflows.panel.origin.deletedSession") : info?.title || t("workflows.panel.picker.untitledSession");
  });
  const meta = computed(() => [props.originLabel ?? (owner() ? ownerLabel() : t("workflows.panel.origin.none")), props.createdLabel, props.durationLabel].filter(Boolean).join(" · "));
  const primary = computed((): WorkflowRunAction | "again" => props.run.state === "awaiting-approval" ? "approve" : isOpen() ? "stop" : resumable() ? "resume" : "again");
  const busy = computed(() => pending()?.id === props.run.id);
  const copyText = computed(() => resultCopyText(detail())?.text ?? null);
  const copyJson = computed(() => resultCopyText(detail())?.json ?? false);
  const runAgain = () => props.onRunAgain(props.run, detail());
  const hasOtherOwner = computed(() => Boolean(owner()) && owner() !== props.sessionId && !ownerDeleted());
  const hasMenu = computed(() => resumable() || Boolean(copyText()) || (!props.wide && hasOtherOwner()) || !isOpen());
  let row: ViewRef | null = null;
  let actions: ViewRef | null = null;
  const contentWidth = async () => {
    const [outer, last] = await Promise.all([row?.measure(), actions?.measure()]);
    if (!outer || !last) return undefined;
    const start = Math.min(outer.pagePosition.x, last.pagePosition.x);
    const end = Math.max(outer.pagePosition.x + outer.bounds.size.width, last.pagePosition.x + last.bounds.size.width);
    return end - start;
  };
  const measured = toolbarFit(FITS.length - 1, () => JSON.stringify([name(), meta(), props.wide, primary(), template(ACTION[primary()].label), hasOtherOwner(), hasMenu()]), contentWidth);

  const header = () => {
    const look: RunLook = LOOKS[lookKey()];
    const ownerId = owner();
    const openOwner = ownerId && hasOtherOwner() ? () => {
      const run = props.run;
      props.onOpenOwner?.(ownerId, run.id, run.directory);
      snapshot(useSessionUIStore).setCurrentSession(ownerId, run.directory);
    } : null;
    const fit = props.toolbarFit ?? FITS[measured.step()];
    const showActionLabel = fit === "full" || fit === "compact";
    const open = isOpen();
    const again = resumable();
    const action = (name: WorkflowRunAction | "again") => (
      <WorkflowActionButton testID={part(name)} action={name} busy={busy()} showLabel={showActionLabel} onPress={name === "again" ? runAgain : () => void act(props.run, name)} />
    );
    const text = copyText();
    const menuOwner = !props.wide && openOwner;
    const display = tab();
    return (
      <View testID={part("header")} class="min-w-0 flex-1 flex-row items-center overflow-hidden px-1">
      <View class="min-w-0 flex-1 flex-row items-center gap-1.5" ref={(view) => { row = view; measured.row(view); }} onLayout={({ bounds }) => measured.onAvailable(bounds.size.width)}>
        {props.lead}
        <View role="image" accessibilityLabel={template(look.labelKey)} class="shrink-0"><Icon name={look.icon} class={cx("size-3.5", look.color)} /></View>
        {fit !== "narrow" ? <Text class={cx(META, "min-w-24 shrink truncate font-medium text-foreground")}>{name()}</Text> : null}
        {props.wide ? <Text class={cx(MICRO, "min-w-0 shrink-[2] truncate text-muted-foreground")}>{meta()}</Text> : null}
        <View role="navigation" accessibilityLabel={t("workflows.panel.view.label")} class="ms-1 shrink-0 flex-row items-center gap-1">
          {TABS.map((entry) => (
            <Tooltip side="bottom" content={<Text>{template(entry.tooltip)}</Text>}>
              <TooltipPressable
                testID={part(entry.id)} role="button" accessibilityLabel={template(entry.label)} accessibilityState={{ selected: entry.id === display }}
                class={cx("h-7 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 flex-row items-center gap-1.5 rounded-md px-2 transition-colors focus-visible:bg-interactive-hover", entry.id === display ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground hover:text-foreground")}
                onPress={() => tab.set(entry.id)}
              >
                <Icon name={entry.icon} class="size-3.5 shrink-0" />
                {props.wide && fit === "full" ? <Text class={cx(META, "whitespace-nowrap")}>{template(entry.label)}</Text> : null}
              </TooltipPressable>
            </Tooltip>
          ))}
        </View>
        <View class="min-w-0 flex-1" accessibilityElementsHidden />
        <View class="shrink-0 flex-row items-center gap-1.5" ref={(view) => { actions = view; }} onLayout={measured.onContent}>
        {props.wide && openOwner ? (
          <Tooltip side="bottom" content={<Text>{ownerLabel()}</Text>}>
            <Button testID={part("owner")} size="sm" variant="ghost" accessibilityLabel={t("workflows.panel.agent.openSession")} onPress={openOwner}>
              <Icon name="chat-4" class="size-3.5" />
              {showActionLabel ? <Text>{t("workflows.panel.run.session")}</Text> : null}
            </Button>
          </Tooltip>
        ) : null}
        {action(primary())}
        {primary() === "approve" ? action("decline") : null}
        {hasMenu() ? (
          <DropdownMenu align="end" trigger={<Button testID={part("more")} tooltip={rowTooltip(<Text>{t("workflows.panel.run.more")}</Text>, { side: "bottom" })} size="sm" variant="ghost" accessibilityLabel={t("workflows.panel.run.more")} class="shrink-0"><Icon name="more" class="size-4" /></Button>}>
            {again ? <DropdownMenuItem testID={part("again-menu")} icon="refresh" label={t("workflows.panel.run.again")} onSelect={runAgain} /> : null}
            {text ? <DropdownMenuItem testID={part("copy")} icon="file-copy" label={t(copyJson() ? "workflows.panel.result.copy" : "workflows.panel.result.copyText")} onSelect={() => void copy(text)} /> : null}
            {menuOwner ? <DropdownMenuItem testID={part("owner-menu")} icon="chat-4" label={t("workflows.panel.agent.openSession")} onSelect={menuOwner} /> : null}
            {!open ? (
              <>
                {again || menuOwner || text ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem testID={part("delete")} variant="destructive" icon="delete-bin" label={t("workflows.panel.delete.action")} onSelect={() => void deleteRun(props.run)} />
              </>
            ) : null}
          </DropdownMenu>
        ) : null}
        </View>
      </View>
        {confirm.dialog}
      </View>
    );
  };

  const progress = () => {
    const run = untracked(() => props.run);
    const failedAgent = run.state === "failed" ? run.agents.find((agent) => agent.state === "failed")?.key ?? null : null;
    return (
      <View testID={part("progress-view")} class="min-h-0 flex-1 flex-row">
        <View class={cx("min-h-0 min-w-0", live() ? "flex-[1.1] border-e-[0.5px] border-oc-edge-strong" : "flex-1")}>
          <WorkflowAgentsView {...props.agentsViewProps} testID={part("agents")} run={props.run} directory={props.directory} activity={live() ? "inline" : "below"} selectedAgent={live() ? selected() : null} onSelectAgent={live() ? selected.set : null} initialOpenAgent={failedAgent} />
        </View>
        {() => live() ? <View testID={part("live")} class="min-h-0 min-w-0 flex-1"><WorkflowLiveColumn {...props.liveColumnProps} run={props.run} directory={props.directory} selected={selected()} onSelect={selected.set} /></View> : null}
      </View>
    );
  };

  return (
    <View testID={props.testID} class="h-full min-h-0">
      <ContextPanelHeaderToolbar>{header}</ContextPanelHeaderToolbar>
      {() => !props.wide ? <Text class={cx(MICRO, "shrink-0 truncate px-3 pt-2 text-muted-foreground")}>{meta()}</Text> : null}
      {() => {
        const display = tab();
        if (display === "progress") return progress();
        return (
          <ScrollableOverlay testID={part(`${display}-view`)} outerClass="min-h-0 flex-1" disableHorizontal>
            {display === "result"
              ? <WorkflowResultView run={props.run} detail={detail()} failed={runDetail()?.failed ?? false} narrow={!props.wide} />
              : <WorkflowScriptView detail={detail()} failed={runDetail()?.failed ?? false} liveLogs={isOpen() ? props.run.logs : null} highlightLines={props.highlightLines} />}
          </ScrollableOverlay>
        );
      }}
    </View>
  );
}
