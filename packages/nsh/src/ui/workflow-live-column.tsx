import { effect, Text, View } from "nsh";

import { workflowAgentTokens } from "@/lib/workflows/model";
import type { WorkflowAgent, WorkflowRun } from "@/lib/workflows/model";

import { clockStep } from "./clock";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SubagentActivityText } from "./subagent-live";
import { Tooltip, TooltipContent } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { WorkflowAgentPlace } from "./workflow-agent-place";
import { AgentDetails } from "./workflow-agents-view";
import type { WorkflowAgentsHost } from "./workflow-agents-view";
import { useHook } from "../state/hooks/use-hook";
import { t, template } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { formatMinutesOrHours } from "../lib/timeFormat";

export type WorkflowAgentWait = "permission" | "question" | null;
export type WorkflowTrailCall = { text: string; running: boolean };
export type WorkflowTrail = { calls: readonly WorkflowTrailCall[]; text: string | null };

export type WorkflowLiveColumnHost = {
  trailFor?: (sessionId: string | undefined, directory: string, limit: number, withText: boolean) => WorkflowTrail;
  waitFor?: (sessionId: string | undefined) => WorkflowAgentWait;
  modelFor?: (agent: WorkflowAgent, runDirectory: string) => string | null;
  loadHistory?: (sessionId: string, directory: string) => void;
  openChildSession?: (sessionId: string, label: string, directory: string) => void;
  fetchAgentDetail?: WorkflowAgentsHost["fetchAgentDetail"];
};

export type WorkflowLiveColumnProps = WorkflowLiveColumnHost & {
  run: WorkflowRun;
  directory: string | null;
  selected: string | null;
  onSelect: (key: string | null) => void;
  testID?: string;
};

type AgentProps = WorkflowLiveColumnProps & { agent: WorkflowAgent };
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LOOK = {
  queued: { icon: "time", tone: "", label: "chat.workflow.agent.queued" },
  running: { icon: "record-circle", tone: "text-status-info", label: "chat.workflow.agent.running" },
  completed: { icon: "checkbox-circle", tone: "text-status-success", label: "chat.workflow.agent.completed" },
  failed: { icon: "close-circle", tone: "text-status-error", label: "chat.workflow.agent.failed" },
  stopped: { icon: "stop", tone: "", label: "chat.workflow.agent.stopped" },
} as const;

const stateLook = (agent: WorkflowAgent, wait: WorkflowAgentWait) => wait ? {
  icon: "alert" as const, tone: "text-status-warning", label: wait === "permission" ? "chat.workStatus.subagent.needsPermission" as const : "chat.workStatus.subagent.askedQuestion" as const,
} : LOOK[agent.state];
const idFor = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const decimal = (value: number) => new NumberFormat("en", { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }).format(value);
const duration = (elapsed: number) => {
  if (!Number.isFinite(elapsed) || elapsed <= 0) return "0.0s";
  if (elapsed < 50) return "<0.1s";
  if (elapsed < 60_000) return `${decimal(elapsed / 1000)}s`;
  return formatMinutesOrHours(Math.round(elapsed / 1000));
};
const tokenLabel = (tokens: number) => {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000) return `${decimal(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) return `${decimal(tokens / 1_000)}K`;
  return String(Math.round(tokens));
};

function AgentClock(props: { agent: WorkflowAgent }) {
  const tick = clockStep(() => !props.agent.replayed && props.agent.startedAt !== undefined && props.agent.endedAt === undefined, "beat");
  return () => {
    const { startedAt, endedAt, replayed } = props.agent;
    if (startedAt === undefined || replayed) return null;
    if (endedAt === undefined) tick();
    return <Text class={`shrink-0 tabular-nums ${MICRO} text-muted-foreground`}>{duration((endedAt ?? Date.now()) - startedAt)}</Text>;
  };
}

function Calls(props: { calls: readonly WorkflowTrailCall[]; testID?: string }) {
  return (
    <View class="min-w-0 flex-col">
      {props.calls.map((call, index) => (
        <View testID={idFor(props.testID, `call-${index}`)} class={`h-6 min-w-0 flex-row items-center gap-1.5 ${MICRO}`}>
          <Icon name={call.running ? "record-circle" : "check"} class={`size-3 ${call.running ? "text-status-info" : "text-muted-foreground"}`} />
          <Text class="min-w-0 shrink truncate text-foreground" tooltip={<TooltipContent><Text>{call.text}</Text></TooltipContent>}>{call.text}</Text>
        </View>
      ))}
    </View>
  );
}

function AgentHeading(props: { agent: WorkflowAgent; wait: WorkflowAgentWait; focused?: boolean }) {
  return () => {
    const look = stateLook(props.agent, props.wait);
    return (
      <View class="w-full min-w-0 flex-row items-center gap-2">
        <View accessibilityLabel={props.focused ? template(look.label) : undefined}>
          <Icon name={look.icon} class={`size-3.5 ${look.tone}`} />
        </View>
        <Text class={`min-w-0 flex-1 truncate font-medium text-foreground ${props.focused ? "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" : META}`}>{props.agent.label}</Text>
        <WorkflowAgentPlace agent={props.agent} />
        {props.wait ? <Text class={`shrink-0 whitespace-nowrap ${MICRO} ${look.tone}`}>{template(look.label)}</Text> : <AgentClock agent={props.agent} />}
      </View>
    );
  };
}

const agentDirectory = (props: AgentProps) => props.agent.directory ?? props.run.directory;

function AgentLane(props: AgentProps) {
  const trail = useHook(() => props.trailFor?.(props.agent.sessionId, agentDirectory(props), 2, false) ?? null);
  const waiting = useHook(() => props.waitFor?.(props.agent.sessionId) ?? null);
  return () => {
    const { agent } = props;
    const dir = agentDirectory(props);
    const calls = trail()?.calls ?? [];
    const wait = waiting();
    const answer = wait !== null && agent.sessionId !== undefined;
    const action = () => {
      if (answer && agent.sessionId) props.openChildSession?.(agent.sessionId, agent.label, dir);
      else props.onSelect(agent.key);
    };
    const lane = (
      <TooltipPressable testID={idFor(props.testID, `lane-${agent.key}`)} role="button" onPress={action} class="w-full min-w-0 flex-col gap-1 rounded-[8px] bg-oc-tile hover:bg-interactive-hover px-3 py-2 text-start">
        <AgentHeading agent={agent} wait={wait} />
        {agent.sessionId ? <View class={`w-full ${MICRO} text-muted-foreground`}><SubagentActivityText childId={agent.sessionId} directory={dir} identity="" /></View> : null}
        {calls.length > 0 ? <Calls testID={idFor(props.testID, `lane-${agent.key}`)} calls={calls} /> : null}
      </TooltipPressable>
    );
    return answer ? <Tooltip content={t("workflows.panel.agent.answerInSession")} triggerClass="w-full">{lane}</Tooltip> : lane;
  };
}

function AgentFocus(props: AgentProps) {
  const trailed = useHook(() => props.trailFor?.(props.agent.sessionId, agentDirectory(props), 8, true) ?? null);
  const waiting = useHook(() => props.waitFor?.(props.agent.sessionId) ?? null);
  const answering = useHook(() => props.modelFor?.(props.agent, props.run.directory) ?? null);
  effect(() => {
    const { agent, run } = props;
    if (agent.sessionId) props.loadHistory?.(agent.sessionId, agent.directory ?? run.directory);
  });
  return () => {
    const { agent, run } = props;
    const dir = agent.directory ?? run.directory;
    const trail = trailed();
    const wait = waiting();
    const model = answering() ?? agent.model;
    const tokens = workflowAgentTokens(agent);
    const facts = [agent.phase, model?.slice(model.indexOf("/") + 1), tokens !== null && !agent.replayed ? t("workflows.panel.summary.tokens", { tokens: tokenLabel(tokens) }) : null].filter(Boolean);
    const session = agent.sessionId;
    return (
      <View testID={idFor(props.testID, "focus")} class="flex-col gap-3">
        <View testID={idFor(props.testID, "back")} role="button" onPress={() => props.onSelect(null)} class={`max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 self-start flex-row items-center gap-1 ${MICRO} text-muted-foreground hover:text-foreground`}>
          <Icon name="arrow-left" class="size-3.5" /><Text>{t("workflows.panel.live.back")}</Text>
        </View>
        <View class="min-w-0 flex-col gap-0.5">
          <AgentHeading agent={agent} wait={wait} focused />
          {facts.length > 0 ? <Text testID={idFor(props.testID, "facts")} class={`truncate ps-5.5 ${MICRO} text-muted-foreground`}>{facts.join(" · ")}</Text> : null}
        </View>
        {trail && trail.calls.length > 0 ? <View>
          <Text class={`mb-1 ${MICRO} font-medium text-muted-foreground`}>{t("workflows.panel.live.doing")}</Text>
          <View class="rounded-[8px] bg-oc-tile px-2.5 py-1"><Calls testID={idFor(props.testID, "focus")} calls={trail.calls} /></View>
        </View> : null}
        {trail?.text ? <View>
          <Text class={`mb-1 ${MICRO} font-medium text-muted-foreground`}>{t("workflows.panel.live.wrote")}</Text>
          <Text testID={idFor(props.testID, "written")} class={`whitespace-pre-wrap break-words ${META} text-foreground/90`}>{trail.text}</Text>
        </View> : null}
        <AgentDetails run={run} agent={agent} inset={false} fetchAgentDetail={props.fetchAgentDetail} onOpenSession={session ? () => props.openChildSession?.(session, agent.label, dir) : null} />
      </View>
    );
  };
}

export function WorkflowLiveColumn(props: WorkflowLiveColumnProps) {
  return () => {
    const { run, selected } = props;
    const picked = selected ? run.agents.find((agent) => agent.key === selected) : undefined;
    const working = run.agents.filter((agent) => agent.state === "running");
    return (
      <ScrollableOverlay testID={props.testID} outerClass="min-h-0 flex-1" class="px-3 py-3" disableHorizontal>
        {picked ? <AgentFocus {...props} agent={picked} /> : (
          <View class="flex-col gap-2">
            <View class="flex-row items-center gap-2">
              <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{t("workflows.panel.live.title")}</Text>
              <Text class={`tabular-nums ${MICRO} text-muted-foreground`}>{t("workflows.panel.live.count", { count: working.length, total: run.agents.length })}</Text>
            </View>
            {working.length === 0 ? <Text class={`${META} text-muted-foreground`}>{t("workflows.panel.live.none")}</Text> : null}
            {working.map((agent) => <AgentLane {...props} agent={agent} />)}
            {working.length > 0 ? <Text class={`mt-1 ${MICRO} text-muted-foreground`}>{t("workflows.panel.live.hint")}</Text> : null}
          </View>
        )}
      </ScrollableOverlay>
    );
  };
}
