import { computed, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { SessionTitles } from "@/components/chat/workflows/workflowRunLabels";
import type { SavedWorkflow } from "@/lib/workflows/api";
import type { WorkflowRun, WorkflowRunState } from "@/lib/workflows/model";
import { HISTORY_GROUP_PREVIEW } from "@/lib/workflows/navigation";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { SavedWorkflowTriggers } from "./saved-workflows-view";
import { ScrollableOverlay } from "./scrollable-overlay";
import { TooltipView } from "./tooltip";

export type WorkflowRunLook = { icon: IconName; color?: string; labelKey: I18nKey };

export type SavedWorkflowPageProps = {
  workflow: SavedWorkflow;
  directory: string;
  runs: WorkflowRun[];
  titles: SessionTitles;
  wide: boolean;
  lead?: JSX.Element;
  onRun: () => void;
  onEdit: () => void;
  onSelectRun: (runId: string) => void;
  runTimeLabel?: (at: number) => string;
  runOrigin?: (run: WorkflowRun) => string;
  formatDuration?: (ms: number) => string;
  workflowRunLook?: (state: WorkflowRunState) => WorkflowRunLook | null;
  refreshSavedWorkflows?: (directory: string, triggeredRuns: string) => void;
  testID?: string;
};

const RAISED = "inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

const RECESSED = "shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]";

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const WIDE_GRID = { gridTemplateColumns: "repeat(auto-fit, minmax(288px, 1fr))" };

const tokenClass = (color: string | undefined): string => {
  const token = color ? /^var\(--([\w-]+)\)$/.exec(color)?.[1] : undefined;
  return token ? `text-${token}` : "";
};

function RunsOfWorkflow(props: {
  runs: WorkflowRun[];
  onSelectRun: (runId: string) => void;
  runTimeLabel?: (at: number) => string;
  runOrigin?: (run: WorkflowRun) => string;
  formatDuration?: (ms: number) => string;
  workflowRunLook?: (state: WorkflowRunState) => WorkflowRunLook | null;
  testID?: string;
}) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const failedOnly = signal(false);
  const showAll = signal(false);
  const listed = () => (failedOnly() ? props.runs.filter((run) => run.state === "failed") : props.runs);
  const shown = () => (showAll() ? listed() : listed().slice(0, HISTORY_GROUP_PREVIEW));
  const origin = (run: WorkflowRun) => props.runOrigin?.(run) ?? "";
  return (
    <View testID={props.testID} class="min-w-0 flex-col gap-1 rounded-[9px] bg-oc-tile px-3 py-2.5">
      <View class="min-w-0 flex-row items-center gap-2">
        <Text role="header" class={`font-medium text-foreground ${LABEL}`}>{t("workflows.panel.savedPage.runs")}</Text>
        <Text class={`tabular-nums text-muted-foreground ${MICRO}`}>{String(props.runs.length)}</Text>
        <View class="flex-1" />
        <View
          role="group"
          accessibilityLabel={t("workflows.panel.savedPage.runs")}
          class={`flex-row items-center gap-0.5 rounded-[9px] bg-foreground/4 p-0.5 ${RECESSED}`}
        >
          {[false, true].map((option) => (
            <View
              testID={testID(option ? "filter-failed" : "filter-all")}
              role="button"
              accessibilityState={{ pressed: failedOnly() === option }}
              onPress={() => failedOnly.set(option)}
              class={cx(
                "h-6 items-center justify-center rounded-[7px] px-2 transition-colors max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9",
                failedOnly() === option ? `${RAISED} bg-surface-background text-foreground dark:bg-surface-elevated` : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Text class={MICRO}>{t(option ? "workflows.panel.savedPage.filterFailed" : "workflows.panel.savedPage.filterAll")}</Text>
            </View>
          ))}
        </View>
      </View>
      {listed().length === 0 ? <Text class={`py-1 text-muted-foreground ${META}`}>{t("workflows.panel.savedPage.noRuns")}</Text> : null}
      {shown().map((run, index) => {
        const look = props.workflowRunLook?.(run.state);
        const span = run.startedAt !== undefined && run.endedAt !== undefined ? props.formatDuration?.(run.endedAt - run.startedAt) ?? "" : "";
        return (
          <View
            testID={testID(`run-${index}`)}
            role="button"
            onPress={() => props.onSelectRun(run.id)}
            class={`h-7 max-[1025px]:pointer-coarse:min-h-9 min-w-0 flex-row items-center gap-2 rounded-[7px] text-foreground/80 hover:text-foreground ${META}`}
          >
            {look ? (
              <View accessibilityLabel={translate(look.labelKey)} class={cx("shrink-0", tokenClass(look.color))}>
                <Icon name={look.icon} class="size-3.5" />
              </View>
            ) : null}
            <Text class="w-28 shrink-0 truncate tabular-nums text-start">{props.runTimeLabel?.(run.createdAt) ?? ""}</Text>
            <Text class={`min-w-0 flex-1 truncate text-start text-muted-foreground ${MICRO}`}>
              {run.state === "failed" && run.error ? `${origin(run)} · ${run.error}` : origin(run)}
            </Text>
            <Text class={`shrink-0 tabular-nums text-muted-foreground ${MICRO}`}>{span}</Text>
          </View>
        );
      })}
      {!showAll() && listed().length > shown().length ? (
        <View testID={testID("show-more")} role="button" onPress={() => showAll.set(true)} class="self-start justify-center py-1 max-[1025px]:pointer-coarse:min-h-9 text-muted-foreground hover:text-foreground">
          <Text class={MICRO}>{t("workflows.panel.nav.showMore", { count: listed().length - shown().length })}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function SavedWorkflowPage(props: SavedWorkflowPageProps) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const triggered = computed(() => props.runs.filter((run) => run.trigger).map((run) => `${run.id}:${run.state}`).join(","));
  effect(() => {
    props.refreshSavedWorkflows?.(props.directory, triggered());
  });
  const args = () => (props.workflow.args ? Object.keys(props.workflow.args) : []);
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <ContextPanelHeaderToolbar>
        <View class="min-w-0 flex-1 flex-row items-center gap-1.5 overflow-hidden ps-1 pe-1">
          {props.lead}
          <Icon name="file-list-2" class="size-3.5 shrink-0 text-muted-foreground" />
          <Text class={`min-w-0 shrink truncate font-medium text-foreground ${META}`}>{props.workflow.name}</Text>
          {props.wide ? <Text class={`shrink-0 text-muted-foreground ${MICRO}`}>{t("workflows.panel.savedPage.kind")}</Text> : null}
          <View class="min-w-0 flex-1" />
          <TooltipView class="shrink-0" tooltip={rowTooltip(t("workflows.panel.savedPage.editTooltip"), { side: "bottom" })}>
            <Button testID={testID("edit")} size="sm" variant="ghost" onPress={props.onEdit} accessibilityLabel={t("workflows.panel.savedPage.edit")}>
              <Icon name="edit" class="size-3.5" />
              {props.wide ? <Text>{t("workflows.panel.savedPage.edit")}</Text> : null}
            </Button>
          </TooltipView>
          <Button testID={testID("run")} size="sm" variant="outline" disabled={Boolean(props.workflow.error)} onPress={props.onRun} accessibilityLabel={t("workflows.panel.saved.confirmAction")}>
            <Icon name="play" class="size-3.5" />
            <Text>{t("workflows.panel.saved.confirmAction")}</Text>
          </Button>
        </View>
      </ContextPanelHeaderToolbar>
      <ScrollableOverlay outerClass="min-h-0 flex-1" class="px-3 py-3" disableHorizontal>
        <View class="min-w-0 flex-col gap-3">
          {props.workflow.error ? (
            <View testID={testID("error")} class="rounded-[9px] bg-status-warning/10 px-3 py-2">
              <Text class={`text-status-warning ${META}`}>{props.workflow.error}</Text>
            </View>
          ) : props.workflow.description ? <Text testID={testID("description")} class={`text-foreground ${META}`}>{props.workflow.description}</Text> : null}
          <View class={props.wide ? "grid items-start gap-3" : "flex-col gap-3"} style={props.wide ? WIDE_GRID : undefined}>
            <View testID={testID("triggers")} class="min-w-0 rounded-[9px] bg-oc-tile px-3 py-2.5">
              <SavedWorkflowTriggers directory={props.directory} workflow={props.workflow} />
            </View>
            <View class="min-w-0 flex-col gap-3">
              <RunsOfWorkflow
                testID={testID("runs")}
                runs={props.runs}
                onSelectRun={props.onSelectRun}
                runTimeLabel={props.runTimeLabel}
                runOrigin={props.runOrigin}
                formatDuration={props.formatDuration}
                workflowRunLook={props.workflowRunLook}
              />
              <View testID={testID("script")} class="min-w-0 flex-col gap-1 rounded-[9px] bg-oc-tile px-3 py-2.5">
                <Text role="header" class={`font-medium text-foreground ${LABEL}`}>{t("workflows.panel.savedPage.script")}</Text>
                <Text class={`truncate font-mono text-muted-foreground ${MICRO}`} style={{ direction: "ltr" }}>{`.openchamber/workflows/${props.workflow.name}.js`}</Text>
                {props.workflow.phases && props.workflow.phases.length > 0 ? (
                  <Text class={`text-muted-foreground ${MICRO}`}>{t("workflows.panel.savedPage.phases", { phases: props.workflow.phases.join(" · ") })}</Text>
                ) : null}
                {args().length > 0 ? (
                  <Text class={`text-muted-foreground ${MICRO}`}>{t("workflows.panel.savedPage.args", { names: args().join(", ") })}</Text>
                ) : null}
              </View>
            </View>
          </View>
        </View>
      </ScrollableOverlay>
    </View>
  );
}
