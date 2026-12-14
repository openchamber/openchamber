import { effect, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { CompletedTurnStats } from "@/components/chat/work-status/telemetry";

import { currentIntlLocale, t } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { TooltipContent } from "./tooltip";
import { WorkStatusCollapsibleSection, WorkStatusRow, WorkStatusValue } from "./work-status-primitives";

export type { CompletedTurnStats };

export type WorkStatusTelemetrySectionProps = {
  sessionId: string | null;
  directory: string | null;
  stats?: CompletedTurnStats | null;
  idle?: boolean;
  formatTelemetryDuration?: (ms: number) => string;
  formatTelemetryTokens?: (tokens: number) => string;
  formatThroughputRate?: (tps: number) => string;
  reportPresence?: (id: string, present: boolean) => void;
  testID?: string;
};

const formatCost = (cost: number): string => `$${cost.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}`;

type TelemetryRowProps = {
  label: string;
  description: string;
  value: JSX.Element;
  testID?: string;
};

function TelemetryRow(props: TelemetryRowProps) {
  return (
    <View
      testID={props.testID}
      focusable
      class="min-w-0 rounded-md focus-visible:ring-2 focus-visible:ring-ring"
      tooltip={
        <TooltipContent side="top" sideOffset={4} delay={300} class="max-w-[320px] whitespace-normal break-words text-start">
          {/* React's popup balances its paragraphs through inherited text-wrap; a Text takes its own. */}
          <Text class="font-medium text-balance">{props.label}</Text>
          <Text class="text-balance">{props.description}</Text>
        </TooltipContent>
      }
    >
      <WorkStatusRow label={props.label} value={props.value} />
    </View>
  );
}

export function WorkStatusTelemetrySection(props: WorkStatusTelemetrySectionProps) {
  effect(() => {
    const report = props.reportPresence;
    const present = Boolean(props.sessionId);
    report?.("telemetry", present);
    return () => report?.("telemetry", false);
  });

  const duration = (ms: number) => (props.formatTelemetryDuration ?? String)(ms);
  const tokens = (count: number) => (props.formatTelemetryTokens ?? String)(count);
  const rate = (tps: number) => (props.formatThroughputRate ?? String)(tps);
  const rowID = (key: string) => (props.testID ? `${props.testID}-${key}` : undefined);

  return () => {
    if (!props.sessionId) return null;
    const stats = props.stats ?? null;
    const eligibleForStats = props.idle === true;
    const previousTurn = stats !== null && (stats.previousTurn || !eligibleForStats);
    const hasCost = stats !== null && stats.cost !== null && stats.cost > 0;
    const figures = stats ? [
      !hasCost && stats.responseTokensPerSecond !== null ? rate(stats.responseTokensPerSecond) : null,
      stats.elapsedDurationMs !== null ? duration(stats.elapsedDurationMs) : null,
      hasCost && stats.cost !== null ? formatCost(stats.cost) : null,
    ].filter((figure): figure is string => figure !== null).join(" · ") : "";
    const summary = previousTurn
      ? figures
        ? t("chat.workStatus.telemetry.previousTurnRate", { rate: figures })
        : t("chat.workStatus.telemetry.previousTurn")
      : figures || undefined;
    const locale = currentIntlLocale();

    return (
      <WorkStatusCollapsibleSection
        testID={props.testID}
        id="telemetry"
        title={t("chat.workStatus.section.telemetry")}
        icon="bar-chart-2"
        summary={summary}
      >
        {stats ? [
          stats.responseTokensPerSecond !== null ? (
            <TelemetryRow
              testID={rowID("response")}
              label={t("chat.workStatus.telemetry.responseSpeed")}
              description={t("chat.workStatus.telemetry.responseSpeedDescription")}
              value={<WorkStatusValue>{rate(stats.responseTokensPerSecond)}</WorkStatusValue>}
            />
          ) : null,
          stats.tokensPerSecond !== null ? (
            <TelemetryRow
              testID={rowID("speed")}
              label={t("chat.workStatus.telemetry.speed")}
              description={t("chat.workStatus.telemetry.speedDescription")}
              value={<WorkStatusValue>{rate(stats.tokensPerSecond)}</WorkStatusValue>}
            />
          ) : null,
          stats.elapsedDurationMs !== null ? (
            <TelemetryRow
              testID={rowID("elapsed")}
              label={t("chat.workStatus.telemetry.elapsed")}
              description={t("chat.workStatus.telemetry.elapsedDescription")}
              value={<WorkStatusValue>{duration(stats.elapsedDurationMs)}</WorkStatusValue>}
            />
          ) : null,
          stats.totalLlmDurationMs !== null ? (
            <TelemetryRow
              testID={rowID("llm")}
              label={t("chat.workStatus.telemetry.llmDuration")}
              description={t("chat.workStatus.telemetry.llmDurationDescription")}
              value={<WorkStatusValue>{duration(stats.totalLlmDurationMs)}</WorkStatusValue>}
            />
          ) : null,
          stats.totalToolDurationMs !== null ? (
            <TelemetryRow
              testID={rowID("tool")}
              label={t("chat.workStatus.telemetry.toolDuration")}
              description={t("chat.workStatus.telemetry.toolDurationDescription")}
              value={<WorkStatusValue>{duration(stats.totalToolDurationMs)}</WorkStatusValue>}
            />
          ) : null,
          stats.avgTtftMs !== null ? (
            <TelemetryRow
              testID={rowID("ttft")}
              label={t("chat.workStatus.telemetry.ttft")}
              description={t("chat.workStatus.telemetry.ttftDescription")}
              value={<WorkStatusValue>{duration(stats.avgTtftMs)}</WorkStatusValue>}
            />
          ) : null,
          stats.avgFirstOutputMs !== null ? (
            <TelemetryRow
              testID={rowID("first-output")}
              label={t("chat.workStatus.telemetry.firstOutput")}
              description={t("chat.workStatus.telemetry.firstOutputDescription")}
              value={<WorkStatusValue>{duration(stats.avgFirstOutputMs)}</WorkStatusValue>}
            />
          ) : null,
          stats.stepsCount > 1 ? (
            <TelemetryRow
              testID={rowID("steps")}
              label={t("chat.workStatus.telemetry.steps")}
              description={t("chat.workStatus.telemetry.stepsDescription")}
              value={<WorkStatusValue>{String(stats.stepsCount)}</WorkStatusValue>}
            />
          ) : null,
          stats.inputTokens !== null && stats.outputTokens !== null && stats.reasoningTokens !== null && stats.totalGeneratedTokens !== null ? (
            <TelemetryRow
              testID={rowID("tokens")}
              label={t("chat.workStatus.telemetry.tokens")}
              description={t("chat.workStatus.telemetry.tokensDescription", {
                input: formatNumberToLocaleString(stats.inputTokens, locale),
                output: formatNumberToLocaleString(stats.outputTokens, locale),
                reasoning: formatNumberToLocaleString(stats.reasoningTokens, locale),
              })}
              value={(
                <WorkStatusValue>
                  {t("chat.workStatus.telemetry.tokens.inOut", {
                    input: tokens(stats.inputTokens),
                    output: tokens(stats.totalGeneratedTokens),
                  })}
                </WorkStatusValue>
              )}
            />
          ) : null,
          stats.cacheHitPercent !== null ? (
            <TelemetryRow
              testID={rowID("cache-hit")}
              label={t("chat.workStatus.telemetry.cacheHit")}
              description={t("chat.workStatus.telemetry.cacheHitDescription")}
              value={(
                <WorkStatusValue tone={stats.cacheHitPercent >= 50 ? "success" : "default"}>
                  {`${stats.cacheHitPercent}%`}
                </WorkStatusValue>
              )}
            />
          ) : null,
          stats.cost !== null ? (
            <TelemetryRow
              testID={rowID("cost")}
              label={t("chat.workStatus.telemetry.cost")}
              description={t("chat.workStatus.telemetry.costDescription")}
              value={<WorkStatusValue tone="muted">{formatCost(stats.cost)}</WorkStatusValue>}
            />
          ) : null,
        ] : null}
      </WorkStatusCollapsibleSection>
    );
  };
}
