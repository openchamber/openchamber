import { Text, View } from "nsh";
import { z } from "zod";

import {
  workflowCheckedSchema,
  workflowListedSchema,
  workflowResultSchema,
  workflowSavedSchema,
  workflowStoppedSchema,
} from "@/components/chat/message/parts/openChamberToolEnvelope";
import type { JsonValue, ToolPart } from "@/lib/opencode/model";
import { workflowRunSchema, type WorkflowRun } from "@/lib/workflows/model";

import { t, translate } from "../lib/i18n";
import { customColor, tokenTextClass } from "./class-names";
import { panels, Paragraph, type BodyProps, type OpenChamberToolOutputSupport } from "./open-chamber-tool-model";
import { StateIcon } from "./state-icon";
import { Actions, Field, List, ListRow, Section, type OpenActionInput } from "./tool-result-parts";

const answerText = (value: JsonValue | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const plain = z.string().safeParse(value);
  return plain.success ? plain.data : JSON.stringify(value, null, 2);
};

function WorkflowRunState(props: { state: WorkflowRun["state"]; look?: OpenChamberToolOutputSupport["workflowRunLook"] }) {
  const look = props.look?.(props.state);
  if (!look) return <Text>{props.state}</Text>;
  return (
    <View class="flex-row items-center gap-1">
      <StateIcon name={look.icon} color={look.color} class="size-3.5" />
      <Text class={tokenTextClass(look.color)} style={{ color: customColor(look.color) }}>{translate(look.labelKey)}</Text>
    </View>
  );
}

const workflowAction = (props: BodyProps, sessionId: string, runId: string | undefined): OpenActionInput | null => {
  const directory = runId ? props.workflowRunDirectory?.(sessionId, runId) : undefined;
  return panels(props) && directory && runId
    ? { label: t("chat.toolPart.openchamber.open.workflow"), icon: "flow-chart", onOpen: () => props.openWorkflowRunInPanel?.(directory, sessionId, runId) }
    : null;
};

export function WorkflowCheckedBody(props: BodyProps) {
  const parsed = workflowCheckedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { name, description, phases } = parsed.data;
  return (
    <>
      <Paragraph class="font-medium text-foreground">{name}</Paragraph>
      {description ? <Paragraph class="text-muted-foreground">{description}</Paragraph> : null}
      {phases.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.field.phases")}>
          <View class="min-w-0 flex-col gap-0.5">
            {phases.map((phase, index) => (
              <ListRow primary={`${index + 1}. ${phase}`} />
            ))}
          </View>
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

export function WorkflowStatusBody(props: BodyProps) {
  const parsed = workflowRunSchema.safeParse(props.data);
  const run = parsed.success ? parsed.data : null;
  if (!run) return null;
  const open = () => workflowAction(props, run.parentSessionId ?? "", run.id);
  const done = run.agents.filter((agent) => agent.state === "completed").length;
  return (
    <>
      <Paragraph class="font-medium text-foreground">{run.name}</Paragraph>
      <Field label={t("chat.toolPart.openchamber.field.state")}>
        <WorkflowRunState state={run.state} look={props.workflowRunLook} />
      </Field>
      {run.currentPhase ? <Field label={t("chat.toolPart.openchamber.field.phase")}>{run.currentPhase}</Field> : null}
      {run.agents.length > 0 ? (
        <Field label={t("chat.toolPart.openchamber.field.agents")}>{t("chat.toolPart.openchamber.workflow.agentsDone", { done, count: run.agents.length })}</Field>
      ) : null}
      {run.error ? <Paragraph class="text-status-error">{run.error}</Paragraph> : null}
      {run.resultPreview ? <Paragraph class="line-clamp-6 text-foreground">{run.resultPreview}</Paragraph> : null}
      <Actions open={open()} />
    </>
  );
}

export function WorkflowResultBody(props: BodyProps & { part: ToolPart }) {
  const parsed = workflowResultSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const answer = parsed.data;
  const open = () => workflowAction(props, props.part.sessionID, answer.runId);
  const text = answerText("agent" in answer ? answer.agent.result : answer.result);
  const error = "agent" in answer ? answer.agent.error : answer.error;
  return (
    <>
      {"agent" in answer ? <Field label={t("chat.toolPart.openchamber.field.agent")}>{answer.agent.label}</Field> : null}
      {"state" in answer ? (
        <Field label={t("chat.toolPart.openchamber.field.state")}>
          <WorkflowRunState state={answer.state} look={props.workflowRunLook} />
        </Field>
      ) : null}
      {error ? <Paragraph class="text-status-error">{error}</Paragraph> : null}
      {text ? <Paragraph>{text}</Paragraph> : null}
      <Actions open={open()} />
    </>
  );
}

export function WorkflowListedBody(props: BodyProps) {
  const parsed = workflowListedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { workflows, runs } = parsed.data;
  return (
    <>
      {workflows.length + runs.length === 0 ? <List count={0}>{null}</List> : null}
      {workflows.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.workflow.saved")}>
          <List count={workflows.length}>
            {workflows.map((workflow) => (
              <ListRow primary={workflow.name} secondary={workflow.error ?? workflow.description} />
            ))}
          </List>
        </Section>
      ) : null}
      {runs.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.workflow.runs")}>
          <List count={runs.length}>
            {runs.map((run) => (
              <ListRow primary={run.name} secondary={run.state ? <WorkflowRunState state={run.state} look={props.workflowRunLook} /> : undefined} />
            ))}
          </List>
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

export function WorkflowChangedBody(props: BodyProps & { part: ToolPart }) {
  const parsed = workflowStoppedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const open = () => workflowAction(props, props.part.sessionID, parsed.data.runId);
  const { reused } = parsed.data;
  return (
    <>
      {reused ? <Paragraph class="text-muted-foreground">{t("chat.toolPart.openchamber.workflow.reused", { count: reused })}</Paragraph> : null}
      <Actions open={open()} />
    </>
  );
}

export function WorkflowSavedBody(props: BodyProps) {
  const parsed = workflowSavedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  return (
    <>
      <Paragraph class="font-medium text-foreground">{parsed.data.name}</Paragraph>
      <Field label={t("chat.toolPart.openchamber.field.file")}>{parsed.data.path}</Field>
      <Actions />
    </>
  );
}
