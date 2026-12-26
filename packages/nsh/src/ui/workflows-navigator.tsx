import { computed, context, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { SavedWorkflow } from "@/lib/workflows/api";
import { openWorkflowQuestions } from "@/lib/workflows/model";
import type { WorkflowRun } from "@/lib/workflows/model";
import { buildWorkflowNavigation, HISTORY_GROUP_PREVIEW } from "@/lib/workflows/navigation";
import type { WorkflowRunGroup } from "@/lib/workflows/navigation";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";
import { formatRunDuration, ownerLabel, runOrigin, runTimeLabel, savedWorkflowIcon, workflowRunLook } from "./workflows-navigator.labels";
import type { SessionTitles } from "./workflows-navigator.labels";

export type { SessionTitles };

export type WorkflowSelection = { kind: "run"; runId: string } | { kind: "saved"; name: string } | null;

export type WorkflowsNavigatorProps = {
  runs: WorkflowRun[];
  saved: SavedWorkflow[];
  titles: SessionTitles;
  selection: WorkflowSelection;
  actionsAtRest: boolean;
  ownsHeader: boolean;
  touch: boolean;
  onSelectRun: (runId: string) => void;
  onSelectSaved: (name: string) => void;
  onRunSaved: (workflow: SavedWorkflow) => void;
  onNew: () => void;
  testID?: string;
};

const TouchContext = context(false);
const TestIDContext = context<string | undefined>(undefined);

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const ROW_BUTTON = "max-[1025px]:pointer-coarse:min-h-9";

const rowClass = (selected: boolean, touch: boolean) => cx(
  "group/row w-full min-w-0 flex-row items-center gap-2 rounded-md px-2 py-1 transition-colors",
  touch ? "min-h-11" : "min-h-8",
  selected ? "bg-interactive-selection text-interactive-selection-foreground" : "text-foreground/80 hover:bg-interactive-hover/50 hover:text-foreground",
);

const testIDFor = (name: string) => {
  const root = TestIDContext();
  return root ? `${root}-${name}` : undefined;
};

function Caption(props: { label: string; count?: number; testID?: string }) {
  return (
    <View testID={props.testID} class={`flex-row items-center gap-1.5 px-2 pb-1 pt-4 ${META} text-muted-foreground`}>
      <Text class="min-w-0 shrink truncate">{props.label}</Text>
      {props.count !== undefined ? <Text class={`ms-auto tabular-nums ${MICRO}`}>{String(props.count)}</Text> : null}
    </View>
  );
}

function RunRow(props: { run: WorkflowRun; title: string; detail: string; selected: boolean; onSelect: () => void }) {
  const touch = TouchContext();
  const testID = testIDFor(`run-${props.run.id}`);
  const look = () => workflowRunLook(openWorkflowQuestions(props.run).length > 0 ? "waiting" : props.run.state);
  return (
    <View
      testID={testID}
      role="button"
      accessibilityLabel={[t(look().labelKey), props.title, props.detail].filter(Boolean).join(" ")}
      accessibilityState={{ current: props.selected ? true : undefined }}
      tooltip={rowTooltip(`${props.title}\n${props.detail}`)}
      onPress={props.onSelect}
      class={cx(rowClass(props.selected, touch), !touch && ROW_BUTTON, "flex-col items-stretch gap-0", FOCUS_FILL)}
    >
      <View class="min-w-0 flex-row items-center gap-1.5">
        <View accessibilityLabel={t(look().labelKey)} role="image">
          <Icon name={look().icon} class={cx("size-3 shrink-0", look().colorClass)} />
        </View>
        <Text class={`min-w-0 flex-1 truncate text-start ${META}`}>{props.title}</Text>
      </View>
      {props.detail ? <Text class={`truncate text-start ${MICRO} text-muted-foreground`}>{props.detail}</Text> : null}
    </View>
  );
}

function HistoryGroup(props: {
  group: WorkflowRunGroup;
  open: boolean;
  searching: boolean;
  selectedRunId: string | null;
  savedNames: ReadonlySet<string>;
  detail: (run: WorkflowRun, withQuestion: boolean) => string;
  onToggle: () => void;
  onSelectRun: (runId: string) => void;
}) {
  const touch = TouchContext();
  const showAll = signal(false);
  const shown = () => (props.searching || showAll() ? props.group.runs : props.group.runs.slice(0, HISTORY_GROUP_PREVIEW));
  const hidden = () => props.group.runs.length - shown().length;
  return (
    <View>
      <View
        testID={testIDFor(`group-${props.group.name}`)}
        role="button"
        accessibilityLabel={`${props.group.name}${props.savedNames.has(props.group.name) ? "" : ` ${t("workflows.panel.nav.notSaved")}`} ${props.group.runs.length}`}
        accessibilityState={{ expanded: props.open }}
        onPress={props.onToggle}
        class={cx(touch ? "h-11" : "h-7 max-[1025px]:pointer-coarse:h-9", "w-full min-w-0 flex-row items-center gap-1.5 rounded-md px-2 text-foreground hover:bg-interactive-hover/50", FOCUS_FILL)}
      >
        <Icon name="arrow-right-s" class={cx("size-3.5 shrink-0 text-muted-foreground transition-transform", props.open && "rotate-90 rtl:-rotate-90")} />
        <Text class={`min-w-0 shrink truncate ${META}`}>{props.group.name}</Text>
        {props.savedNames.has(props.group.name) ? null : (
          <Text class={`shrink-0 ${MICRO} text-muted-foreground`}>{t("workflows.panel.nav.notSaved")}</Text>
        )}
        <Text class={`ms-auto shrink-0 tabular-nums ${MICRO} text-muted-foreground`}>{String(props.group.runs.length)}</Text>
      </View>
      {props.open ? (
        <View class="flex-col ps-3.5">
          {shown().map((run) => (
            <RunRow
              run={run}
              title={runTimeLabel(run.createdAt)}
              detail={props.detail(run, false)}
              selected={run.id === props.selectedRunId}
              onSelect={() => props.onSelectRun(run.id)}
            />
          ))}
          {hidden() > 0 ? (
            <View
              testID={testIDFor(`group-${props.group.name}-more`)}
              role="button"
              accessibilityLabel={t("workflows.panel.nav.showMore", { count: hidden() })}
              onPress={() => showAll.set(true)}
              class={cx("self-start px-2 text-muted-foreground hover:text-foreground", touch ? "min-h-11 justify-center" : `justify-center py-1 ${ROW_BUTTON}`)}
            >
              <Text class={MICRO}>{t("workflows.panel.nav.showMore", { count: hidden() })}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function SavedRow(props: { workflow: SavedWorkflow; selected: boolean; actionsAtRest: boolean; onSelect: () => void; onRun: () => void }) {
  const touch = TouchContext();
  const runLabel = () => t("workflows.panel.saved.runAria", { name: props.workflow.name });
  const secondary = () => props.workflow.error ?? props.workflow.description;
  return (
    <View testID={testIDFor(`saved-${props.workflow.name}`)} class={cx(rowClass(props.selected, touch), "p-0 pe-1")}>
      <View
        testID={testIDFor(`saved-${props.workflow.name}-open`)}
        role="button"
        accessibilityLabel={secondary() ? `${props.workflow.name} ${secondary()}` : props.workflow.name}
        accessibilityState={{ current: props.selected ? true : undefined }}
        tooltip={rowTooltip(secondary())}
        onPress={props.onSelect}
        class={`min-w-0 flex-1 flex-col px-2 py-1 ${ROW_BUTTON} ${FOCUS_FILL}`}
      >
        <View class="min-w-0 flex-row items-center gap-1.5">
          <Icon
            name={props.workflow.error ? "error-warning" : savedWorkflowIcon(props.workflow)}
            class={cx("size-3 shrink-0", props.workflow.error ? "text-status-warning" : "text-muted-foreground")}
          />
          <Text class={`min-w-0 flex-1 truncate text-start ${META}`}>{props.workflow.name}</Text>
        </View>
        {secondary() ? <Text class={`truncate text-start ${MICRO} text-muted-foreground`}>{secondary() ?? ""}</Text> : null}
      </View>
      {props.workflow.error ? null : (
        <Tooltip side="bottom" sideOffset={6} content={<Text>{runLabel()}</Text>}>
          <Button
            testID={testIDFor(`saved-${props.workflow.name}-run`)}
            size="xs"
            variant="ghost"
            onPress={props.onRun}
            accessibilityLabel={runLabel()}
            class={cx(!props.actionsAtRest && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100")}
          >
            <Icon name="play" class="size-3.5" />
          </Button>
        </Tooltip>
      )}
    </View>
  );
}

function Section(props: { children: JSX.Element; testID?: string }) {
  return <View testID={props.testID} role="group">{props.children}</View>;
}

export function WorkflowsNavigator(props: WorkflowsNavigatorProps) {
  const query = signal("");
  const openByUser = signal<ReadonlyMap<string, boolean>>(new Map());
  const navigation = computed(() =>
    buildWorkflowNavigation(props.runs, props.saved, query(), (sessionId) => ownerLabel(props.titles(sessionId))));
  const selectedRunId = () => (props.selection?.kind === "run" ? props.selection.runId : null);
  const selectedGroup = () => {
    const runId = selectedRunId();
    return runId ? navigation().history.find((group) => group.runs.some((run) => run.id === runId))?.name ?? null : null;
  };
  const savedNames = computed(() => new Set(props.saved.map((workflow) => workflow.name)));
  const searching = () => query().trim().length > 0;
  const isOpen = (name: string, index: number) => searching() || (openByUser().get(name) ?? (index === 0 || name === selectedGroup()));
  const toggle = (name: string, open: boolean) => openByUser.set(new Map(openByUser()).set(name, !open));
  const empty = () => {
    const nav = navigation();
    return nav.needsYou.length === 0 && nav.running.length === 0 && nav.saved.length === 0 && nav.history.length === 0;
  };
  const detail = (run: WorkflowRun, withQuestion: boolean) => {
    const question = withQuestion ? openWorkflowQuestions(run)[0] : undefined;
    if (question) return question.question;
    if (run.state === "awaiting-approval") return t("workflows.panel.nav.awaitingApproval");
    const parts = [runOrigin(run, props.titles)];
    if (run.startedAt !== undefined && run.endedAt !== undefined) parts.push(formatRunDuration(run.endedAt - run.startedAt));
    if (run.state === "failed" && run.error) parts.push(run.error);
    return parts.join(" · ");
  };
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const searchRow = () => (
    <View testID={part("search-row")} class={cx("min-w-0 flex-row items-center gap-1.5", props.ownsHeader ? "flex-1 px-1" : "shrink-0 px-2 pt-2")}>
      <View class="relative min-w-0 flex-1 flex-row items-center">
        <Icon name="search" class="pointer-events-none absolute start-2 z-10 size-3.5 text-muted-foreground" />
        <Input
          testID={part("search")}
          size="compact"
          value={query()}
          onChange={(next) => query.set(next)}
          placeholder={t("workflows.panel.nav.search")}
          label={t("workflows.panel.nav.searchAria")}
          class="ps-7"
          inputClass="text-[12.5px] max-[1025px]:pointer-coarse:text-[16px]"
        />
      </View>
      <Tooltip side="bottom" sideOffset={6} content={<Text>{t("workflows.panel.nav.newTooltip")}</Text>}>
        <Button testID={part("new")} size="sm" onPress={props.onNew}>
          <Icon name="add" class="size-3.5" />
          <Text>{t("workflows.panel.nav.new")}</Text>
        </Button>
      </Tooltip>
    </View>
  );

  return (
    <TestIDContext.Provider value={props.testID}>
      <TouchContext.Provider value={props.touch}>
        <View testID={props.testID} class="h-full min-h-0 flex-col">
          {props.ownsHeader ? <ContextPanelHeaderToolbar>{searchRow()}</ContextPanelHeaderToolbar> : searchRow()}
          <ScrollableOverlay testID={part("list")} outerClass="min-h-0 flex-1" contentClass="px-1.5 pb-3" disableHorizontal>
            {empty() && searching() ? (
              <Text testID={part("no-matches")} class={`px-2 pt-4 ${META} text-muted-foreground`}>
                {t("workflows.panel.nav.noMatches", { query: query().trim() })}
              </Text>
            ) : null}
            {navigation().needsYou.length > 0 ? (
              <Section testID={part("needs-you")}>
                <Caption label={t("workflows.panel.nav.needsYou")} count={navigation().needsYou.length} />
                {navigation().needsYou.map((run) => (
                  <RunRow run={run} title={run.name} detail={detail(run, true)} selected={run.id === selectedRunId()} onSelect={() => props.onSelectRun(run.id)} />
                ))}
              </Section>
            ) : null}
            {navigation().running.length > 0 ? (
              <Section testID={part("running")}>
                <Caption label={t("workflows.panel.nav.running")} count={navigation().running.length} />
                {navigation().running.map((run) => (
                  <RunRow run={run} title={run.name} detail={detail(run, false)} selected={run.id === selectedRunId()} onSelect={() => props.onSelectRun(run.id)} />
                ))}
              </Section>
            ) : null}
            {navigation().saved.length > 0 ? (
              <Section testID={part("saved")}>
                <Caption label={t("workflows.panel.nav.saved")} count={navigation().saved.length} />
                {navigation().saved.map((workflow) => (
                  <SavedRow
                    workflow={workflow}
                    selected={props.selection?.kind === "saved" && props.selection.name === workflow.name}
                    actionsAtRest={props.actionsAtRest}
                    onSelect={() => props.onSelectSaved(workflow.name)}
                    onRun={() => props.onRunSaved(workflow)}
                  />
                ))}
              </Section>
            ) : null}
            {navigation().history.length > 0 ? (
              <Section testID={part("history")}>
                <Caption label={t("workflows.panel.nav.history")} />
                {navigation().history.map((group, index) => (
                  <HistoryGroup
                    group={group}
                    open={isOpen(group.name, index)}
                    searching={searching()}
                    selectedRunId={selectedRunId()}
                    savedNames={savedNames()}
                    detail={detail}
                    onToggle={() => toggle(group.name, isOpen(group.name, index))}
                    onSelectRun={props.onSelectRun}
                  />
                ))}
              </Section>
            ) : null}
          </ScrollableOverlay>
        </View>
      </TouchContext.Provider>
    </TestIDContext.Provider>
  );
}
