import { Text, View, computed, signal } from "nsh";

import { selectWorkflowsShown } from "@/lib/workflows/availability";
import type { WorkflowRunAction } from "@/lib/workflows/api";
import { canResumeWorkflowRun, groupWorkflowAgentsByPhase, type WorkflowRun, type WorkflowRunState } from "@/lib/workflows/model";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { Icon, type IconName } from "./icon";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { WorkflowQuestionBlock, type WorkflowQuestionBlockProps } from "./workflow-question-block";

export type WorkflowRunStateLabelKey =
  | "chat.workflow.state.awaitingApproval"
  | "chat.workflow.state.running"
  | "chat.workflow.state.waiting"
  | "chat.workflow.state.completed"
  | "chat.workflow.state.failed"
  | "chat.workflow.state.stopped"
  | "chat.workflow.state.declined";
export type WorkflowRunLook = { icon: IconName; color?: string; labelKey: WorkflowRunStateLabelKey };
export type WorkflowRunsStatus = "idle" | "loading" | "ready" | "error";

export type WorkflowRunCardProps = {
  sessionId: string;
  runId: string;
  run?: WorkflowRun | null;
  status?: WorkflowRunsStatus;
  workflowRunLook?: (state: WorkflowRunState) => WorkflowRunLook;
  sendWorkflowRunAction?: (run: WorkflowRun, action: WorkflowRunAction) => Promise<void>;
  openWorkflowRunInPanel?: (directory: string, ownerKey: string, runId: string) => void;
  answerWorkflowQuestion?: WorkflowQuestionBlockProps["answerWorkflowQuestion"];
  isVSCodeRuntime?: boolean;
  inMessage?: boolean;
  testID?: string;
};

const TILE = "my-2 rounded-xl bg-oc-tile px-3 py-2.5";
const tokenOf = (color: string | undefined) => /^var\(--([\w-]+)\)$/.exec(color ?? "")?.[1] ?? null;

export function WorkflowRunCard(props: WorkflowRunCardProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const available = computed(() => useUIStore((state) => state.agentWorkflowFeatureAvailable));
  const shown = computed(() => useUIStore(selectWorkflowsShown));
  const run = () => (shown() ? props.run ?? null : null);

  return (
    <If
      when={shown()}
      else={(
        <View testID={props.testID} class={TILE}>
          <Text class="text-[14px] leading-[20px] text-muted-foreground">{t(available() ? "chat.workflow.turnedOff" : "chat.workflow.unavailable")}</Text>
        </View>
      )}
    >
      <If
        when={run()}
        else={(
          <View testID={props.testID} class={`${TILE} flex-row items-center`}>
            <Text class="text-[14px] leading-[20px] text-muted-foreground">
              {props.status === "ready"
                ? t("chat.workflow.unavailable")
                : props.status === "error"
                  ? t("chat.workflow.loadFailed")
                  : t("chat.workflow.loading")}
            </Text>
            {props.status !== "ready" && props.status !== "error" ? <BusyDots testID={id("loading-dots")} class="text-[14px] leading-[20px]" /> : null}
          </View>
        )}
      >
        {(current: () => WorkflowRun) => <WorkflowRunCardBody {...props} run={current()} />}
      </If>
    </If>
  );
}

function WorkflowRunCardBody(props: WorkflowRunCardProps & { run: WorkflowRun }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const pending = signal<string | null>(null);
  const act = (run: WorkflowRun, action: WorkflowRunAction) => {
    const send = props.sendWorkflowRunAction;
    if (!send) return;
    const runId = run.id;
    pending.set(runId);
    void send(run, action)
      .catch((error: Error) => {
        toast.error(t("chat.workflow.actionFailed"), { description: error.message });
      })
      .finally(() => {
        if (pending() === runId) pending.set(null);
      });
  };
  const look = () => props.workflowRunLook?.(props.run.state) ?? null;
  const lookToken = () => tokenOf(look()?.color);
  const phases = computed(() => groupWorkflowAgentsByPhase(props.run));
  const busy = () => pending() === props.run.id;
  const panelAvailable = () => !props.isVSCodeRuntime;
  const phaseText = () => `text-[13px] ${props.inMessage ? "leading-[26px]" : "leading-[19.5px]"}`;
  const openRunLabel = () => t("chat.workStatus.workflow.openRun", { name: props.run.name });

  return (
    <View testID={props.testID} class={TILE}>
      <View class="min-w-0 flex-row items-center gap-2">
        <Icon name="flow-chart" class="size-4 shrink-0 text-muted-foreground" />
        {panelAvailable() ? (
          <Tooltip content={<Text>{openRunLabel()}</Text>} sideOffset={6} triggerClass="min-w-0 shrink">
            <TooltipPressable
              testID={id("name")}
              role="button"
              accessibilityLabel={openRunLabel()}
              class="min-w-0 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 max-[1025px]:pointer-coarse:justify-center"
              onPress={() => props.openWorkflowRunInPanel?.(props.run.directory, props.run.parentSessionId ?? `directory:${props.run.directory}`, props.run.id)}
            >
              <Text class="min-w-0 truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground/80 hover:text-foreground">{props.run.name}</Text>
            </TooltipPressable>
          </Tooltip>
        ) : (
          <Text testID={id("name")} class="min-w-0 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{props.run.name}</Text>
        )}
        {look() ? (
          <View testID={id("state")} class={`ms-auto shrink-0 flex-row items-center gap-1 ${lookToken() ? `text-${lookToken()}` : ""}`}>
            <Icon name={look()!.icon} class="size-3.5" />
            <Text class="text-[12px] leading-[16px]">{t(look()!.labelKey)}</Text>
          </View>
        ) : null}
      </View>
      <Text testID={id("description")} class="mt-1 text-[14px] leading-[20px] text-muted-foreground">{props.run.description}</Text>

      {phases().length > 0 ? (
        <View testID={id("phases")} class="mt-2 flex-col gap-0.5">
          {phases().map((phase, index) => (
            <View testID={id(`phase-${index}`)} class="min-w-0 flex-row items-center gap-2">
              <Text class={`min-w-0 flex-1 truncate text-start ${phaseText()} text-foreground`}>{phase.title ?? t("chat.workflow.phase.unphased")}</Text>
              {phase.agents.length > 0 ? (
                <Text testID={id(`phase-${index}-count`)} class={`shrink-0 ${phaseText()} tabular-nums text-muted-foreground`}>
                  {`${phase.done}/${phase.agents.length}`}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      <WorkflowQuestionBlock run={props.run} answerWorkflowQuestion={props.answerWorkflowQuestion} />

      {props.run.error && (props.run.state === "failed" || props.run.state === "stopped") ? (
        <Text testID={id("error")} class={`mt-2 ${phaseText()} ${props.run.state === "failed" ? "text-status-error" : ""}`}>{props.run.error}</Text>
      ) : null}

      {props.run.state === "awaiting-approval" ? (
        <View class="mt-3 flex-row flex-wrap items-center gap-2">
          <Tooltip content={<Text>{t("contextTooltips.workspace.workflow.approve")}</Text>} triggerClass="shrink-0">
            <Button testID={id("approve")} size="sm" disabled={busy()} onPress={() => act(props.run, "approve")}>
              <Icon name="play" class="size-3.5" />
              <Text>{t("chat.workflow.action.run")}</Text>
            </Button>
          </Tooltip>
          <Tooltip content={<Text>{t("contextTooltips.workspace.workflow.decline")}</Text>} triggerClass="shrink-0">
            <Button testID={id("decline")} size="sm" variant="outline" disabled={busy()} onPress={() => act(props.run, "decline")} label={t("chat.workflow.action.decline")} />
          </Tooltip>
        </View>
      ) : props.run.state === "running" || props.run.state === "waiting" ? (
        <View class="mt-3 flex-row items-center gap-2">
          <Tooltip content={<Text>{t("contextTooltips.workspace.workflow.stop")}</Text>} triggerClass="shrink-0">
            <Button testID={id("stop")} size="sm" variant="outline" disabled={busy()} onPress={() => act(props.run, "stop")}>
              <Icon name="stop" class="size-3.5" />
              <Text>{t("chat.workflow.action.stop")}</Text>
            </Button>
          </Tooltip>
        </View>
      ) : canResumeWorkflowRun(props.run) ? (
        <View class="mt-3 flex-row items-center gap-2">
          <Tooltip content={<Text>{t("contextTooltips.workspace.workflow.resume")}</Text>} triggerClass="shrink-0">
            <Button testID={id("resume")} size="sm" variant="outline" disabled={busy()} onPress={() => act(props.run, "resume")}>
              <Icon name="restart" class="size-3.5" />
              <Text>{t("chat.workflow.action.resume")}</Text>
            </Button>
          </Tooltip>
        </View>
      ) : null}
    </View>
  );
}
