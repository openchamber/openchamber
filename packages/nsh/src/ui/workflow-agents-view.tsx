import { cleanup, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { groupWorkflowAgentsByPhase, workflowAgentTokens, workflowAgentsTotals, workflowRunTotals } from "@/lib/workflows/model";
import type { WorkflowAgent, WorkflowAgentDetail, WorkflowQuestion, WorkflowRun, WorkflowStep } from "@/lib/workflows/model";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { cx } from "./class-names";
import { clockStep } from "./clock";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SubagentActivityText } from "./subagent-live";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { WorkflowAgentPlace } from "./workflow-agent-place";
import { WorkflowAnswerBlock } from "./workflow-answer-block";
import { WorkflowQuestionBlock } from "./workflow-question-block";
import type { WorkflowQuestionBlockProps } from "./workflow-question-block";
import { formatCost, formatTelemetryDuration, formatTelemetryTokens, workflowAgentLook } from "./workflow-agents-view.labels";
import type { WorkflowAgentWait } from "./workflow-agents-view.labels";

type PhaseGroup = ReturnType<typeof groupWorkflowAgentsByPhase>[number];
type ActivityPlacement = "inline" | "below" | "none";
type SpendColumns = { tokens: boolean; cost: boolean };
type PhaseSpan = { start: number | undefined; end: number | undefined };

export type WorkflowAgentsHost = {
  fetchAgentDetail?: (run: { id: string; directory: string }, agentKey: string) => Promise<WorkflowAgentDetail>;
  agentWait?: (sessionId: string | undefined) => WorkflowAgentWait;
  agentModel?: (agent: WorkflowAgent, directory: string) => string | null;
  openChildSession?: (sessionId: string, label: string, directory: string) => void;
  answerWorkflowQuestion?: WorkflowQuestionBlockProps["answerWorkflowQuestion"];
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const shortModel = (model: string): string => model.slice(model.indexOf("/") + 1);

function Duration(props: { start: number | undefined; end: number | undefined; class?: string }) {
  const second = clockStep(() => props.start !== undefined && props.end === undefined, "second");
  const now = () => {
    second();
    return Date.now();
  };
  return (
    <>
      {props.start === undefined ? null : (
        <Text class={cx("shrink-0 whitespace-nowrap tabular-nums", props.class)}>{formatTelemetryDuration((props.end ?? now()) - props.start)}</Text>
      )}
    </>
  );
}

const phaseSpan = (agents: WorkflowAgent[]): PhaseSpan => {
  const starts = agents.flatMap((agent) => (agent.startedAt === undefined || agent.replayed ? [] : [agent.startedAt]));
  if (starts.length === 0) return { start: undefined, end: undefined };
  const open = agents.some((agent) => agent.state === "running" || agent.state === "queued");
  const ends = agents.flatMap((agent) => (agent.endedAt === undefined ? [] : [agent.endedAt]));
  return { start: Math.min(...starts), end: open ? undefined : Math.max(...ends, ...starts) };
};

function PhaseStrip(props: { run: WorkflowRun; groups: PhaseGroup[]; testID?: string }) {
  const titled = () => props.groups.filter((group) => group.title !== null);
  return (
    <>
      {titled().length === 0 ? null : (
        <View testID={props.testID} class="flex-row gap-1.5 pb-1">
          {titled().map((group) => {
            const others = [...group.steps.map((step) => step.state === "completed"), ...group.questions.map((question) => Boolean(question.answer))];
            const total = group.agents.length || others.length;
            const finished = group.agents.length > 0 ? group.done : others.filter(Boolean).length;
            const span = phaseSpan(group.agents);
            const current = (props.run.state === "running" || props.run.state === "waiting") && props.run.currentPhase === group.title;
            return (
              <View class="min-w-[7.5rem] flex-1 rounded-lg bg-surface-elevated px-2.5 py-2">
                <Text class={cx("truncate text-foreground", META, current && "font-semibold")}>{group.title ?? ""}</Text>
                <View class={`mt-0.5 flex-row items-center gap-1.5 text-muted-foreground ${MICRO}`}>
                  {total > 0 ? <Text class="tabular-nums">{`${finished}/${total}`}</Text> : <Text>{t("workflows.panel.phase.waiting")}</Text>}
                  {group.agents.length > 0 ? <Duration start={span.start} end={span.end} class="ms-auto" /> : null}
                </View>
                <View class="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                  {total > 0 ? (
                    <View
                      class={cx("h-full rounded-full", group.failed > 0 ? "bg-status-warning" : "bg-status-success")}
                      style={{ width: `${Math.round((finished / total) * 100)}%` }}
                    />
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}

export type AgentDetailsProps = {
  run: WorkflowRun;
  agent: WorkflowAgent;
  onOpenSession: (() => void) | null;
  inset?: boolean;
  fetchAgentDetail?: WorkflowAgentsHost["fetchAgentDetail"];
  testID?: string;
};

export function AgentDetails(props: AgentDetailsProps) {
  const detail = signal<WorkflowAgentDetail | null>(null);
  const failed = signal(false);
  const promptOpen = signal(false);

  effect(() => {
    const [key] = [props.agent.key, props.agent.state] as const;
    let current = true;
    failed.set(false);
    const load = props.fetchAgentDetail?.({ id: props.run.id, directory: props.run.directory }, key) ?? Promise.reject(new Error("unavailable"));
    load.then(
      (next) => {
        if (current) detail.set(next);
      },
      () => {
        if (current) failed.set(true);
      },
    );
    cleanup(() => {
      current = false;
    });
  });

  return (
    <View testID={props.testID} class={cx("flex-col gap-2", (props.inset ?? true) && "mb-1.5 ms-5 rounded-lg bg-surface-elevated px-3 py-2.5")}>
      {props.agent.error ? <Text class={cx(META, props.agent.state === "failed" && "text-status-error")}>{props.agent.error}</Text> : null}
      {failed() ? <Text class={`${META} text-muted-foreground`}>{t("workflows.panel.agent.loadFailed")}</Text> : null}
      {!detail() && !failed() ? (
        <View class="flex-row items-baseline">
          <Text class={`${META} text-muted-foreground`}>{t("workflows.panel.agent.loading")}</Text>
          <BusyDots class={META} />
        </View>
      ) : null}
      {detail() ? (
        <>
          <View>
            <Text role="header" class={`${MICRO} font-medium text-muted-foreground`}>{t("workflows.panel.agent.answer")}</Text>
            <View class="mt-1">
              {() => {
                const answer = detail()?.result;
                return answer === undefined
                  ? <Text class={`${META} text-muted-foreground`}>{t("workflows.panel.agent.noAnswer")}</Text>
                  : <WorkflowAnswerBlock answer={answer} />;
              }}
            </View>
          </View>
          <View>
            <Tooltip
              sideOffset={6}
              content={<Text>{t(promptOpen() ? "contextTooltips.workspace.workflow.promptHide" : "contextTooltips.workspace.workflow.promptShow")}</Text>}
            >
              <TooltipPressable
                testID={props.testID ? `${props.testID}-prompt-toggle` : undefined}
                role="button"
                accessibilityLabel={t("workflows.panel.agent.prompt")}
                accessibilityState={{ expanded: promptOpen() }}
                onPress={() => promptOpen.set(!promptOpen())}
                class={`max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 flex-row items-center gap-1 self-start font-medium text-muted-foreground hover:text-foreground ${MICRO}`}
              >
                <Icon name="arrow-right-s" class={cx("size-3.5 transition-transform", promptOpen() && "rotate-90 rtl:-rotate-90")} />
                <Text>{t("workflows.panel.agent.prompt")}</Text>
              </TooltipPressable>
            </Tooltip>
            {promptOpen() ? (
              <ScrollableOverlay outerClass="mt-1 max-h-72" disableHorizontal>
                <Text class={`whitespace-pre-wrap font-mono text-foreground ${MICRO}`}>{detail()?.prompt ?? ""}</Text>
              </ScrollableOverlay>
            ) : null}
          </View>
        </>
      ) : null}
      {props.onOpenSession ? (
        <View class="self-start">
          <Tooltip sideOffset={6} content={<Text>{t("contextTooltips.workspace.workflow.agentSession")}</Text>}>
            <Button size="xs" variant="ghost" onPress={() => props.onOpenSession?.()}>
              <Icon name="chat-4" class="size-3.5" />
              <Text>{t("workflows.panel.agent.openSession")}</Text>
            </Button>
          </Tooltip>
        </View>
      ) : null}
    </View>
  );
}

function AgentRow(props: {
  run: WorkflowRun;
  agent: WorkflowAgent;
  showModel: boolean;
  columns: SpendColumns;
  open: boolean;
  selected: boolean;
  activity: ActivityPlacement;
  onToggle: () => void;
  onOpenSession: (() => void) | null;
  host: WorkflowAgentsHost;
  testID?: string;
}) {
  const wait = useHook(() => props.host.agentWait?.(props.agent.sessionId) ?? null);
  const look = () => workflowAgentLook(props.agent.state, wait());
  const answering = useHook(() => props.host.agentModel?.(props.agent, props.run.directory) ?? null);
  const model = () => answering() ?? props.agent.model ?? null;
  const tokens = () => workflowAgentTokens(props.agent);
  const live = () => (props.agent.state === "running" && props.agent.sessionId ? props.agent.sessionId : null);
  const answer = () => (wait() ? props.onOpenSession : null);
  const onModel = signal(false);
  return (
    <>
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={props.agent.label}
        accessibilityState={{ expanded: answer() ? undefined : props.open, current: props.selected ? true : undefined }}
        tooltip={onModel() ? undefined : rowTooltip(answer() ? t("workflows.panel.agent.answerInSession") : props.agent.label)}
        onPress={() => (answer() ?? props.onToggle)()}
        class={cx(
          `h-7 max-[1025px]:pointer-coarse:min-h-9 w-full min-w-0 flex-row items-center gap-2 rounded-md ${META}`,
          props.selected ? "-mx-1.5 bg-interactive-selection px-1.5 text-interactive-selection-foreground" : "text-foreground/80 hover:text-foreground",
        )}
      >
        <View role="image" accessibilityLabel={t(look().labelKey)}>
          <Icon name={look().icon} class={cx("size-3.5 shrink-0", look().colorClass)} />
        </View>
        <Text class={cx("min-w-0 shrink truncate", !(live() && props.activity === "inline") && "flex-1")}>{props.agent.label}</Text>
        <WorkflowAgentPlace agent={props.agent} />
        {() => {
          const childId = live();
          return childId && props.activity === "inline" ? (
            <View class={`min-w-0 flex-1 text-muted-foreground ${MICRO}`}>
              <SubagentActivityText childId={childId} directory={props.agent.directory ?? props.run.directory} identity="" />
            </View>
          ) : null;
        }}
        {props.agent.replayed ? <Text class={`shrink-0 text-muted-foreground ${MICRO}`}>{t("chat.workflow.agent.reused")}</Text> : null}
        {props.showModel && model() ? (
          <Text onMouseEnter={() => onModel.set(true)} onMouseLeave={() => onModel.set(false)} tooltip={rowTooltip(model())} class={`max-w-[9rem] shrink-0 truncate rounded-full bg-muted px-1.5 text-muted-foreground ${MICRO}`} style={{ direction: "ltr" }}>
            {shortModel(model() ?? "")}
          </Text>
        ) : null}
        {wait() ? (
          <Text class={cx("shrink-0 whitespace-nowrap", MICRO, look().colorClass)}>{t(look().labelKey)}</Text>
        ) : (
          <Duration start={props.agent.replayed ? undefined : props.agent.startedAt} end={props.agent.endedAt} class={`min-w-12 text-end text-muted-foreground ${MICRO}`} />
        )}
        {props.columns.tokens ? (
          <Text class={`min-w-12 shrink-0 whitespace-nowrap text-end tabular-nums text-muted-foreground ${MICRO}`}>
            {tokens() === null || props.agent.replayed ? "" : formatTelemetryTokens(tokens() ?? 0)}
          </Text>
        ) : null}
        {props.columns.cost ? (
          <Text class={`min-w-14 shrink-0 whitespace-nowrap text-end tabular-nums text-muted-foreground ${MICRO}`} style={{ direction: "ltr" }}>
            {props.agent.usage && !props.agent.replayed && props.agent.usage.cost > 0 ? formatCost(props.agent.usage.cost) : ""}
          </Text>
        ) : null}
      </View>
      {() => {
        const childId = live();
        return childId && props.activity === "below" ? (
          <View class={`-mt-1 ps-5.5 text-muted-foreground ${MICRO}`}>
            <SubagentActivityText childId={childId} directory={props.agent.directory ?? props.run.directory} identity="" />
          </View>
        ) : null;
      }}
      {props.open ? (
        <AgentDetails testID={props.testID ? `${props.testID}-details` : undefined} run={props.run} agent={props.agent} onOpenSession={props.onOpenSession} fetchAgentDetail={props.host.fetchAgentDetail} />
      ) : null}
    </>
  );
}

function StepRow(props: { step: WorkflowStep; open: boolean; onToggle: () => void; testID?: string }) {
  const failed = () => props.step.state === "failed";
  return (
    <>
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={props.step.name}
        accessibilityState={{ expanded: props.open }}
        tooltip={rowTooltip(props.step.name)}
        onPress={props.onToggle}
        class={`h-7 max-[1025px]:pointer-coarse:min-h-9 w-full min-w-0 flex-row items-center gap-2 rounded-md text-foreground/80 hover:text-foreground ${META}`}
      >
        <View role="image" accessibilityLabel={t(failed() ? "workflows.panel.step.failed" : "workflows.panel.step.completed")}>
          <Icon name={failed() ? "close-circle" : "braces"} class={cx("size-3.5 shrink-0", failed() ? "text-status-error" : "text-muted-foreground")} />
        </View>
        <Text class="min-w-0 flex-1 truncate">{props.step.name}</Text>
        {props.step.replayed ? <Text class={`shrink-0 text-muted-foreground ${MICRO}`}>{t("chat.workflow.agent.reused")}</Text> : null}
        <Duration start={props.step.replayed ? undefined : props.step.startedAt} end={props.step.endedAt} class={`min-w-12 text-end text-muted-foreground ${MICRO}`} />
      </View>
      {props.open ? (
        <View class="mb-1.5 ms-5 rounded-lg bg-surface-elevated px-3 py-2.5">
          {failed()
            ? <Text class={`${META} text-status-error`}>{props.step.error ?? ""}</Text>
            : <Text class={`whitespace-pre-wrap font-mono text-foreground ${MICRO}`}>{props.step.preview ?? t("workflows.panel.step.noResult")}</Text>}
        </View>
      ) : null}
    </>
  );
}

function QuestionRow(props: { question: WorkflowQuestion; testID?: string }) {
  const answer = () => (props.question.answer ? [props.question.answer.choice, props.question.answer.note].filter(Boolean).join(" · ") : null);
  return (
    <View
      testID={props.testID}
      tooltip={rowTooltip(answer() ? `${props.question.question}\n${answer()}` : props.question.question)}
      class={`h-7 w-full min-w-0 flex-row items-center gap-2 text-foreground/80 ${META}`}
    >
      <View role="image" accessibilityLabel={t(answer() === null ? "chat.workflow.state.waiting" : "workflows.panel.question.answered")}>
        <Icon name="question" class={cx("size-3.5 shrink-0", answer() === null ? "text-status-warning" : "text-muted-foreground")} />
      </View>
      <Text class="min-w-0 flex-1 truncate">{props.question.question}</Text>
      {answer() ? <Text class={`max-w-[45%] shrink-0 truncate text-muted-foreground ${MICRO}`}>{answer() ?? ""}</Text> : null}
    </View>
  );
}

type PhaseRow =
  | { kind: "step"; step: WorkflowStep; at: number }
  | { kind: "question"; question: WorkflowQuestion; at: number }
  | { kind: "agent"; agent: WorkflowAgent; at: number };

const phaseRows = (group: PhaseGroup): PhaseRow[] => [
  ...group.steps.map((step): PhaseRow => ({ kind: "step", step, at: step.startedAt })),
  ...group.questions.map((question): PhaseRow => ({ kind: "question", question, at: question.askedAt })),
  ...group.agents.map((agent): PhaseRow => ({ kind: "agent", agent, at: agent.startedAt ?? Number.POSITIVE_INFINITY })),
].sort((left, right) => left.at - right.at);

const spendText = (agents: readonly WorkflowAgent[], columns: SpendColumns): string | null => {
  const totals = workflowAgentsTotals(agents);
  if (totals.measured === 0) return null;
  const parts: string[] = [];
  if (columns.tokens) parts.push(formatTelemetryTokens(totals.tokens));
  if (columns.cost && totals.cost > 0) parts.push(formatCost(totals.cost));
  return parts.length > 0 ? parts.join(" · ") : null;
};

const phaseModel = (agents: WorkflowAgent[]): string | null => {
  const models = new Set(agents.map((agent) => agent.model ?? null));
  const [only] = models;
  return models.size === 1 && only ? shortModel(only) : null;
};

const lastScriptLine = (run: WorkflowRun): string | null => {
  for (let index = run.logs.length - 1; index >= 0; index -= 1) {
    const message = run.logs[index]?.message;
    if (message) return message;
  }
  return null;
};

function RunStatusLine(props: { run: WorkflowRun; testID?: string }) {
  const line = () => lastScriptLine(props.run);
  const shown = () => (props.run.state === "running" || props.run.state === "waiting") && (Boolean(props.run.currentPhase) || Boolean(line()));
  return (
    <>
      {shown() ? (
        <View testID={props.testID} class={`mb-2 min-w-0 flex-row items-center gap-1.5 text-muted-foreground ${MICRO}`}>
          <Icon name="record-circle" class="size-3 shrink-0 text-status-info" />
          {props.run.currentPhase ? <Text class="shrink-0 text-foreground">{props.run.currentPhase}</Text> : null}
          {props.run.currentPhase && line() ? <Text accessibilityElementsHidden>·</Text> : null}
          {line() ? <Text tooltip={rowTooltip(line())} class="min-w-0 shrink truncate">{t("workflows.panel.progress.script", { message: line() ?? "" })}</Text> : null}
        </View>
      ) : null}
    </>
  );
}

export type WorkflowAgentsViewProps = WorkflowAgentsHost & {
  run: WorkflowRun;
  directory: string | null;
  selectedAgent?: string | null;
  onSelectAgent?: ((key: string) => void) | null;
  activity?: ActivityPlacement;
  initialOpenAgent?: string | null;
  testID?: string;
};

export function WorkflowAgentsView(props: WorkflowAgentsViewProps) {
  const groups = () => groupWorkflowAgentsByPhase(props.run);
  const openAgents = signal<ReadonlySet<string>>(new Set(props.initialOpenAgent ? [props.initialOpenAgent] : []));
  const toggledPhases = signal<ReadonlySet<string>>(new Set());
  const totals = () => workflowRunTotals(props.run);
  const columns = (): SpendColumns => ({ tokens: totals().measured > 0, cost: totals().cost > 0 });
  const done = () => props.run.agents.filter((agent) => agent.state === "completed").length;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const flip = (set: typeof openAgents, key: string) => {
    const next = new Set(set());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    set.set(next);
  };

  const phase = (group: PhaseGroup): JSX.Element => {
    if (group.agents.length === 0 && group.steps.length === 0 && group.questions.length === 0) return null;
    const key = group.title ?? "";
    const finished = group.done + group.failed === group.agents.length;
    const foldedByDefault = (props.run.state === "running" || props.run.state === "waiting") && finished;
    const expanded = foldedByDefault === toggledPhases().has(key);
    const model = phaseModel(group.agents);
    const spend = spendText(group.agents, columns());
    return (
      <View testID={part(`phase-${key || "unphased"}`)} class="mt-3">
        <View
          testID={part(`phase-${key || "unphased"}-toggle`)}
          role="button"
          accessibilityLabel={group.title ?? t("chat.workflow.phase.unphased")}
          accessibilityState={{ expanded }}
          onPress={() => flip(toggledPhases, key)}
          class={`h-7 max-[1025px]:pointer-coarse:min-h-9 w-full min-w-0 flex-row items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground ${MICRO}`}
        >
          <Icon name="arrow-right-s" class={cx("size-3.5 shrink-0 transition-transform", expanded && "rotate-90 rtl:-rotate-90")} />
          <Text class="min-w-0 shrink truncate">{group.title ?? t("chat.workflow.phase.unphased")}</Text>
          {model ? <Text class="min-w-0 shrink truncate font-normal" style={{ direction: "ltr" }}>{`· ${model}`}</Text> : null}
          {spend ? <Text class="ms-auto shrink-0 tabular-nums font-normal" style={{ direction: "ltr" }}>{spend}</Text> : null}
          {group.agents.length > 0 ? (
            <Text class={cx("shrink-0 tabular-nums font-normal", !spend && "ms-auto")}>
              {spend ? `· ${group.done}/${group.agents.length}` : `${group.done}/${group.agents.length}`}
            </Text>
          ) : null}
        </View>
        {expanded
          ? phaseRows(group).map((row) => {
            if (row.kind === "question") return <QuestionRow testID={part(`question-${row.question.key}`)} question={row.question} />;
            if (row.kind === "step") {
              const stepKey = `step:${row.step.key}`;
              return <StepRow testID={part(`step-${row.step.key}`)} step={row.step} open={openAgents().has(stepKey)} onToggle={() => flip(openAgents, stepKey)} />;
            }
            const agent = row.agent;
            const sessionId = agent.sessionId;
            return (
              <AgentRow
                testID={part(`agent-${agent.key}`)}
                run={props.run}
                agent={agent}
                showModel={model === null}
                columns={columns()}
                open={!props.onSelectAgent && openAgents().has(agent.key)}
                selected={(props.selectedAgent ?? null) === agent.key}
                activity={props.activity ?? "none"}
                onToggle={() => (props.onSelectAgent ? props.onSelectAgent(agent.key) : flip(openAgents, agent.key))}
                onOpenSession={sessionId && props.openChildSession ? () => props.openChildSession?.(sessionId, agent.label, agent.directory ?? props.run.directory) : null}
                host={props}
              />
            );
          })
          : null}
      </View>
    );
  };

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="px-3 py-3" disableHorizontal>
        <WorkflowQuestionBlock run={props.run} answerWorkflowQuestion={props.answerWorkflowQuestion} />
        <RunStatusLine testID={part("status")} run={props.run} />
        <PhaseStrip testID={part("strip")} run={props.run} groups={groups()} />
        {groups().map(phase)}
      </ScrollableOverlay>
      <View testID={part("summary")} class={`shrink-0 flex-row flex-wrap items-center gap-x-1.5 border-t border-oc-edge px-3 py-2 text-muted-foreground ${MICRO}`}>
        <Text class="tabular-nums">{t("workflows.panel.summary.agents", { done: done(), total: props.run.agents.length })}</Text>
        {props.run.startedAt !== undefined ? (
          <>
            <Text accessibilityElementsHidden>·</Text>
            <Duration
              start={props.run.startedAt}
              end={props.run.state === "running" || props.run.state === "waiting" ? undefined : props.run.endedAt ?? props.run.startedAt}
            />
          </>
        ) : null}
        {totals().measured > 0 ? (
          <>
            <Text accessibilityElementsHidden>·</Text>
            <Text class="tabular-nums">{t("workflows.panel.summary.tokens", { tokens: formatTelemetryTokens(totals().tokens) })}</Text>
            {totals().cost > 0 ? (
              <>
                <Text accessibilityElementsHidden>·</Text>
                <Text class="tabular-nums" style={{ direction: "ltr" }}>{formatCost(totals().cost)}</Text>
              </>
            ) : null}
          </>
        ) : null}
      </View>
    </View>
  );
}
