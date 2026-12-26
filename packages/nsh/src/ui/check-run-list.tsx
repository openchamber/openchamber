import { Image, Text, View, reduceMotion } from "nsh";
import { Link } from "nsh/base";

import type { CheckRunExpansion } from "@/components/views/git/checkRunState";
import type { CIRun, CIStep } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Collapsible, CollapsibleContent } from "./collapsible";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";

export type CheckRunListProps = {
  runs: CIRun[];
  now: number;
  expansion: CheckRunExpansion;
  formatTimestamp: (value?: string) => string;
  formatElapsedDuration?: (startISO?: string, endISO?: string, now?: number) => string | null;
  isFailedConclusion?: (conclusion?: string | null) => boolean;
  onOpenRun?: (url: string) => void;
  testID?: string;
};

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const ERROR_FILL = "bg-status-error-background/60";
const STEP_ROW = `w-full flex-row items-center gap-2 rounded-[9px] px-2 py-1 text-start ${MICRO}`;
const ICON = "size-4 shrink-0 tint-current";
const PROSE = "whitespace-pre-wrap break-words";
const RAW_NUMBER = new NumberFormat("en-US", { useGrouping: false });
const NON_FAILURE = new Set(["", "success", "neutral", "skipped"]);

function elapsedLabel(startedAt?: string, completedAt?: string, now = Date.now()): string | null {
  const start = Date.parse(startedAt ?? "");
  const end = completedAt ? Date.parse(completedAt) : now;
  const elapsed = end - start;
  if (!Number.isFinite(elapsed) || elapsed <= 0) return null;

  const minutes = Math.floor(elapsed / 60_000);
  if (minutes === 0) return "<1m";
  const parts: string[] = [];
  if (minutes >= 60) parts.push(`${RAW_NUMBER.format(Math.floor(minutes / 60))}h`);
  if (minutes % 60 !== 0) parts.push(`${RAW_NUMBER.format(minutes % 60)}m`);
  return parts.join(" ");
}

function failedConclusion(conclusion?: string | null): boolean {
  return !NON_FAILURE.has(conclusion?.toLowerCase() ?? "");
}

function partID(id: string | undefined, part: string): string | undefined {
  return id === undefined ? undefined : `${id}-${part}`;
}

type StepProps = {
  step: CIStep;
  stepKey: string;
  testID?: string;
  list: CheckRunListProps;
};

function CheckStep(props: StepProps) {
  const expanded = () => props.list.expansion.steps.has(props.stepKey);
  const step = () => props.step;
  const row = () => (
    <>
      <Text testID={partID(props.testID, "name")} class="min-w-0 shrink truncate">{step().name}</Text>
      {step().conclusion ? <Text testID={partID(props.testID, "conclusion")} class="ms-auto shrink-0">{step().conclusion}</Text> : null}
    </>
  );
  return () => (props.list.isFailedConclusion ?? failedConclusion)(step().conclusion) ? (
    <Collapsible open={expanded()}>
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={`${step().name} ${step().conclusion ?? ""}`.trim()}
        accessibilityState={{ expanded: expanded() }}
        onPress={() => props.list.expansion.toggleStep(props.stepKey)}
        class={`${STEP_ROW} bg-destructive/10 text-destructive ${FOCUS_FILL}`}
      >
        <Image
          src={expanded() ? icons["arrow-down-s"] : icons["arrow-right-s"]}
          class={`${ICON} ${expanded() ? "" : "rtl:-scale-x-100"}`}
          accessibilityElementsHidden
        />
        {row()}
      </View>
      <CollapsibleContent>
        <View class="pt-1 ps-6">
          <View testID={partID(props.testID, "details")} class={`gap-1 rounded-[9px] bg-tile-inset px-2 py-2 text-muted-foreground ${MICRO}`}>
            {step().number === undefined ? null : <Text testID={partID(props.testID, "number")}>{`${t("gitView.pr.checks.stepLabel")}: ${RAW_NUMBER.format(step().number ?? 0)}`}</Text>}
            {step().status ? <Text testID={partID(props.testID, "status")}>{`${t("gitView.pr.checks.statusLabel")}: ${step().status}`}</Text> : null}
            {step().conclusion ? <Text testID={partID(props.testID, "result")}>{`${t("gitView.pr.checks.conclusionLabel")}: ${step().conclusion}`}</Text> : null}
            {step().startedAt ? <Text testID={partID(props.testID, "started")}>{`${t("gitView.pr.checks.startedLabel")}: ${props.list.formatTimestamp(step().startedAt)}`}</Text> : null}
            {step().completedAt ? <Text testID={partID(props.testID, "completed")}>{`${t("gitView.pr.checks.completedLabel")}: ${props.list.formatTimestamp(step().completedAt)}`}</Text> : null}
          </View>
        </View>
      </CollapsibleContent>
    </Collapsible>
  ) : (
    <View testID={props.testID} class={`${STEP_ROW} text-muted-foreground`}>{row()}</View>
  );
}

function CheckRunDetails(props: { run: CIRun; list: CheckRunListProps; testID?: string }) {
  return () => {
    const { run, list } = props;
    const annotations = run.annotations ?? [];
    const steps = run.job?.steps ?? [];
    return (
      <View class="gap-2">
        <View class="flex-row items-start justify-end gap-3">
          {run.detailsUrl ? (
            <Link
              href={run.detailsUrl}
              openWith={list.onOpenRun ? "app" : "system"}
              onOpen={({ href }) => list.onOpenRun?.(href)}
              testID={partID(props.testID, "link")}
              accessibilityLabel={t("gitView.pr.checks.openRun")}
              class={`h-7 shrink-0 flex-row items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 font-medium ${LABEL} bg-btn-outline-bg text-btn-outline-fg hover:bg-btn-outline-bg-hover focus-visible:bg-btn-outline-bg-hover active:bg-btn-outline-bg-active inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]`}
            >
              <Image src={icons["external-link"]} class={ICON} accessibilityElementsHidden />
              <Text>{t("gitView.pr.checks.openRun")}</Text>
            </Link>
          ) : null}
        </View>
        {run.output?.title ? (
          <Text testID={partID(props.testID, "title")} class={`${MICRO} text-foreground`} style={{ writingDirection: "auto" }}>{run.output.title}</Text>
        ) : null}
        {run.output?.summary ? (
          <Text testID={partID(props.testID, "summary")} class={`${MICRO} ${PROSE} text-muted-foreground`} style={{ writingDirection: "auto" }}>{run.output.summary}</Text>
        ) : null}
        {run.output?.text ? (
          <ScrollableOverlay
            frameTestID={partID(props.testID, "output")}
            outerClass="rounded-[9px] bg-tile-inset"
            class="max-h-48"
            contentClass="px-2 py-2"
            disableHorizontal
            fillContainer={false}
          >
            <Text class={`${MICRO} ${PROSE} text-muted-foreground`}>{run.output.text}</Text>
          </ScrollableOverlay>
        ) : null}
        {annotations.length > 0 ? (
          <View class="gap-1">
            <Text testID={partID(props.testID, "annotations")} class={`${MICRO} text-muted-foreground`}>
              {annotations.length > 20
                ? t("gitView.pr.checks.failedAnnotationsShown", { shown: 20, total: annotations.length })
                : t("gitView.pr.checks.failedAnnotations")}
            </Text>
            <View class="gap-1">
              {annotations.slice(0, 20).map((annotation, index) => {
                const { title, level, path, startLine, endLine, message, rawDetails } = annotation;
                const location = path ? ` · ${path}` : "";
                const start = startLine === undefined ? "" : `:${RAW_NUMBER.format(startLine)}`;
                const end = endLine === undefined || endLine === startLine ? "" : `-${RAW_NUMBER.format(endLine)}`;
                return (
                  <View
                    testID={partID(props.testID, `annotation-${index}`)}
                    class={`gap-1 rounded-[9px] px-2 py-2 ${ERROR_FILL}`}
                  >
                    <Text testID={partID(props.testID, `annotation-${index}-heading`)} class={`${MICRO} break-words text-status-error`}>
                      {`${title || level || t("sessions.sidebar.sections.link.issue")}${location}${start}${end}`}
                    </Text>
                    <Text testID={partID(props.testID, `annotation-${index}-message`)} class={`${MICRO} ${PROSE} text-foreground`} style={{ writingDirection: "auto" }}>{message}</Text>
                    {rawDetails ? (
                      <Text testID={partID(props.testID, `annotation-${index}-raw`)} class={`${MICRO} ${PROSE} text-muted-foreground`} style={{ writingDirection: "auto" }}>{rawDetails}</Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}
        {steps.length > 0 ? (
          <View class="gap-1">
            <Text testID={partID(props.testID, "steps")} class={`${MICRO} text-muted-foreground`}>{t("gitView.pr.checks.steps")}</Text>
            <View class="gap-1">
              {steps.map((step, index) => {
                const stepKey = `${run.id ?? "run"}:${run.job?.jobId ?? "job"}:${step.number ?? index}:${step.name}`;
                return <CheckStep stepKey={stepKey} step={step} list={list} testID={partID(props.testID, `step-${index}`)} />;
              })}
            </View>
          </View>
        ) : null}
      </View>
    );
  };
}

function CheckRunRow(props: { run: CIRun; runKey: string; list: CheckRunListProps; testID?: string }) {
  const run = () => props.run;
  const running = () => run().status === "in_progress";
  const waiting = () => run().status === "queued" || run().status === "manual";
  const failed = () => (props.list.isFailedConclusion ?? failedConclusion)(run().conclusion);
  const expanded = () => props.list.expansion.runs.has(props.runKey);
  const hasDetails = () => {
    const { output, annotations, job, detailsUrl } = run();
    return Boolean(output?.title || output?.summary || output?.text || annotations?.length || job?.steps?.length || detailsUrl);
  };
  const name = () => {
    const { name, job } = run();
    return job?.workflowName && job.workflowName !== name ? `${job.workflowName} / ${name}` : name;
  };
  const duration = () => {
    const format = props.list.formatElapsedDuration ?? elapsedLabel;
    return running() ? format(run().startedAt, undefined, props.list.now) : format(run().startedAt, run().completedAt);
  };
  const label = () => [name(), duration()].filter(Boolean).join(" ");

  return (
    <View testID={props.testID} class={`rounded-[7px] ${failed() ? ERROR_FILL : "bg-oc-tile"}`}>
      <View
        testID={partID(props.testID, "trigger")}
        role="button"
        disabled={!hasDetails()}
        accessibilityLabel={label()}
        accessibilityState={{ disabled: !hasDetails(), expanded: hasDetails() ? expanded() : undefined }}
        onPress={() => {
          if (hasDetails()) props.list.expansion.toggleRun(props.runKey);
        }}
        class={`w-full flex-row items-center gap-2 px-2.5 py-2 text-start ${FOCUS_FILL}`}
      >
        {running() ? (
          <Spinner class="text-status-warning" />
        ) : (
          <Image
            src={waiting() ? icons.time : failed() ? icons["close-circle"] : icons["checkbox-circle"]}
            class={`${ICON} ${waiting() ? "text-muted-foreground" : failed() ? "text-status-error" : "text-status-success"}`}
            accessibilityElementsHidden
          />
        )}
        <Text testID={partID(props.testID, "name")} class={`min-w-0 flex-1 truncate text-start text-foreground ${LABEL}`} style={{ writingDirection: "auto" }}>{name()}</Text>
        {duration() ? <Text testID={partID(props.testID, "duration")} class={`shrink-0 tabular-nums text-muted-foreground ${MICRO}`}>{duration()}</Text> : null}
        {hasDetails() ? (
          <Image
            src={icons["arrow-down-s"]}
            accessibilityElementsHidden
            class={`${ICON} text-muted-foreground ${reduceMotion() ? "" : "transition-transform"} ${expanded() ? "rotate-180" : ""}`}
          />
        ) : null}
      </View>
      <If when={expanded() && hasDetails()}>
        <View testID={partID(props.testID, "details")} class="min-w-0 overflow-hidden border-t border-oc-edge-muted p-2.5">
          <CheckRunDetails run={run()} list={props.list} testID={props.testID} />
        </View>
      </If>
    </View>
  );
}

export function CheckRunList(props: CheckRunListProps) {
  return (
    <View testID={props.testID} class="gap-1.5">
      {props.runs.map((run, index) => {
        const runKey = `${run.id ?? "run"}:${run.name}:${index}`;
        return <CheckRunRow runKey={runKey} run={run} list={props} testID={partID(props.testID, `run-${index}`)} />;
      })}
    </View>
  );
}
