import { computed, effect, signal, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import type { WorkflowRunAction } from "@/lib/workflows/api";
import {
  canResumeWorkflowRun,
  groupWorkflowAgentsByPhase,
  isWorkflowRunOpen,
  type WorkflowAgent,
  type WorkflowAgentState,
  type WorkflowRun,
  type WorkflowRunState,
} from "@/lib/workflows/model";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { memo } from "../state/bind";
import { sameJson } from "../state/same-json";
import { icons } from "./icons";
import { ScrollableOverlay } from "./scrollable-overlay";
import { StateIcon } from "./state-icon";
import { WorkStatusCollapsibleSection, WorkStatusRow, WorkStatusRowAction, WorkStatusValue } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";

export type WorkflowStateLook = { icon: keyof typeof icons; color?: string; labelKey: I18nKey };
export type WorkflowAgentWait = "permission" | "question" | null;

export type WorkStatusWorkflowsSectionProps = {
  sessionId: string | null;
  directory: string | null;
  runs?: readonly WorkflowRun[];
  panelAvailable?: boolean;
  openWorkflowRunInPanel?: (directory: string, sessionId: string, runId: string) => void;
  openChildSession?: (childId: string, label: string, childDirectory?: string) => void;
  pendingRunId?: string | null;
  onRunAction?: (run: WorkflowRun, action: WorkflowRunAction) => void;
  agentWait?: (sessionId: string | undefined) => WorkflowAgentWait;
  workflowRunLook?: (state: WorkflowRunState) => WorkflowStateLook;
  workflowAgentLook?: (state: WorkflowAgentState, wait: WorkflowAgentWait) => WorkflowStateLook;
  onPresenceChange?: (id: string, present: boolean) => void;
  testID?: string;
};

const SECTION_ID = "workflows";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function StateGlyph(props: { look: WorkflowStateLook | undefined }) {
  const touch = WorkStatusTouch();
  return (
    <View class={`${touch ? "size-5" : "size-[0.8125rem]"} shrink-0 items-center justify-center`}>
      {props.look ? (
        <StateIcon name={props.look.icon} color={props.look.color} class={touch ? "size-4" : "size-3"} />
      ) : null}
    </View>
  );
}

const lookLabel = (look: WorkflowStateLook | undefined) => (look ? [translate(look.labelKey)] : []);

function AgentStatusRow(props: {
  agent: WorkflowAgent;
  onOpen: (() => void) | undefined;
  wait: WorkflowAgentWait;
  look: WorkflowStateLook | undefined;
  testID?: string;
}) {
  return () => {
    const { agent, wait, look } = props;
    const stateLabel = look ? translate(look.labelKey) : "";
    return (
      <WorkStatusRow
        testID={props.testID}
        class="ps-8"
        leading={<StateGlyph look={look} />}
        label={agent.label}
        labelDir="auto"
        tooltip={agent.error ?? agent.preview}
        onClick={props.onOpen}
        ariaLabel={[t("chat.workStatus.workflow.openAgent", { name: agent.label }), ...lookLabel(look)].join(". ")}
        value={
          wait || agent.state === "failed" || agent.replayed ? (
            <WorkStatusValue tone={wait ? "warning" : agent.state === "failed" ? "error" : "muted"}>
              {wait || agent.state === "failed" ? stateLabel : t("chat.workflow.agent.reused")}
            </WorkStatusValue>
          ) : null
        }
      />
    );
  };
}

const runProgress = (run: WorkflowRun): string | null => {
  const phase = groupWorkflowAgentsByPhase(run).find((group) => group.title === run.currentPhase && group.agents.length > 0);
  if (!phase) return null;
  return `${phase.title ?? ""} ${phase.done}/${phase.agents.length}`.trim();
};

const drawnFields = (run: WorkflowRun) => [run.name, run.error ?? run.description, run.state, canResumeWorkflowRun(run), run.state === "running" ? runProgress(run) : null];
const drawsTheSame = (one: WorkflowRun, other: WorkflowRun) => sameJson(drawnFields(one), drawnFields(other));

export function WorkStatusWorkflowsSection(props: WorkStatusWorkflowsSectionProps) {
  const toggled = signal<ReadonlySet<string>>(new Set());
  const runs = () => props.runs ?? [];

  effect(() => {
    const present = runs().length > 0;
    const report = props.onPresenceChange;
    report?.(SECTION_ID, present);
    return () => report?.(SECTION_ID, false);
  });

  const act = (run: WorkflowRun, action: WorkflowRunAction) => props.onRunAction?.(run, action);
  const runLook = (run: WorkflowRun) => props.workflowRunLook?.(run.state);
  const toggle = (runId: string) => {
    const next = new Set(toggled());
    if (next.has(runId)) next.delete(runId);
    else next.add(runId);
    toggled.set(next);
  };

  const actionsOf = (run: WorkflowRun, panel: boolean): JSX.Element => {
    const busy = props.pendingRunId === run.id;
    const id = part(props.testID, `run-${run.id}`);
    if (run.state === "awaiting-approval") {
      return (
        <>
          <WorkStatusRowAction testID={part(id, "approve")} tone="info" disabled={busy} onClick={() => act(run, "approve")}>
            {t("chat.workflow.action.run")}
          </WorkStatusRowAction>
          <WorkStatusRowAction testID={part(id, "decline")} disabled={busy} onClick={() => act(run, "decline")}>
            {t("chat.workflow.action.decline")}
          </WorkStatusRowAction>
        </>
      );
    }
    if (!panel && (run.state === "running" || run.state === "waiting")) {
      return (
        <WorkStatusRowAction testID={part(id, "stop")} disabled={busy} onClick={() => act(run, "stop")}>
          {t("chat.workflow.action.stop")}
        </WorkStatusRowAction>
      );
    }
    if (canResumeWorkflowRun(run)) {
      return (
        <WorkStatusRowAction testID={part(id, "resume")} disabled={busy} onClick={() => act(run, "resume")}>
          {t("chat.workflow.action.resume")}
        </WorkStatusRowAction>
      );
    }
    if (!panel) return null;
    const look = runLook(run);
    if (run.state === "waiting") return <WorkStatusValue tone="warning">{look ? translate(look.labelKey) : ""}</WorkStatusValue>;
    const progress = run.state === "running" ? runProgress(run) : null;
    return progress ? <WorkStatusValue tone="muted">{progress}</WorkStatusValue> : null;
  };

  const present = computed(() => runs().length > 0);
  const newestFirst = computed(() => runs().slice().reverse());
  const panelShown = computed(() => props.panelAvailable !== false && props.sessionId !== null && props.directory !== null);
  const summary = () => {
    const open = runs().filter(isWorkflowRunOpen).length;
    return open > 0 ? `${open}/${runs().length}` : runs().length;
  };
  const press = (run: WorkflowRun) => {
    const { sessionId, directory } = props;
    if (panelShown() && sessionId && directory) props.openWorkflowRunInPanel?.(directory, sessionId, run.id);
    else toggle(run.id);
  };

  const phasesOf = (run: WorkflowRun): JSX.Element => {
    if (panelShown() || isWorkflowRunOpen(run) === toggled().has(run.id)) return null;
    return groupWorkflowAgentsByPhase(run).map((phase, phaseIndex) => (
      <>
        <WorkStatusRow
          testID={part(props.testID, `run-${run.id}-phase-${phaseIndex}`)}
          class="ps-5"
          label={phase.title ?? t("chat.workflow.phase.unphased")}
          labelDir={phase.title ? "auto" : undefined}
          value={phase.agents.length > 0 ? <WorkStatusValue tone="muted">{`${phase.done}/${phase.agents.length}`}</WorkStatusValue> : null}
        />
        {phase.agents.map((agent) => {
          const sessionOf = agent.sessionId;
          const wait = props.agentWait?.(sessionOf) ?? null;
          return (
            <AgentStatusRow
              testID={part(props.testID, `agent-${agent.key}`)}
              agent={agent}
              wait={wait}
              look={props.workflowAgentLook?.(agent.state, wait)}
              onOpen={sessionOf ? () => props.openChildSession?.(sessionOf, agent.label, agent.directory) : undefined}
            />
          );
        })}
      </>
    ));
  };

  const runRow = (latest: Accessor<WorkflowRun>) => {
    const run = memo(latest, drawsTheSame);
    return (
      <WorkStatusRow
        testID={part(props.testID, `run-${run().id}`)}
        leading={<StateGlyph look={runLook(run())} />}
        label={run().name}
        labelDir="auto"
        tooltip={run().error ?? run().description}
        onClick={() => press(run())}
        ariaLabel={[panelShown() ? t("chat.workStatus.workflow.openRun", { name: run().name }) : run().name, ...lookLabel(runLook(run()))].join(". ")}
        value={actionsOf(run(), panelShown())}
      />
    );
  };

  return () => {
    if (!present()) return null;
    return (
      <WorkStatusCollapsibleSection
        testID={props.testID}
        id={SECTION_ID}
        title={t("chat.workStatus.section.workflows")}
        icon="flow-chart"
        defaultExpanded
        summary={summary()}
      >
        <ScrollableOverlay outerClass="max-h-72" disableHorizontal>
          <Each of={newestFirst()} key={(run) => run.id}>{(run) => (
            <>
              {runRow(run)}
              {() => phasesOf(run())}
            </>
          )}</Each>
        </ScrollableOverlay>
      </WorkStatusCollapsibleSection>
    );
  };
}
