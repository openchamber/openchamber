import { Canvas, Text, token, View } from "nsh";

import { formatCost } from "@/components/chat/work-status/subagentCost";
import type { SubagentCostRollup } from "@/components/chat/work-status/useSubagentCostRollup";
import type { useCurrentContextReading } from "@/components/layout/useCurrentContextReading";

import { t } from "../lib/i18n";
import { formatMoney } from "../lib/money";
import { cx } from "./class-names";

export type ContextRingProps = {
  percent: number;
  arcColor?: string;
  className?: string;
  currentColor?: string;
  testID?: string;
};

export type ContextRailTooltipDetailsProps = {
  showCostBreakdown?: boolean;
  contextReading?: ReturnType<typeof useCurrentContextReading>;
  costRollup?: Pick<SubagentCostRollup, "totalCost" | "ownCost" | "subagentCost">;
  testID?: string;
};

const ROW = "text-start text-[12px] leading-[17px] text-muted-foreground";
const RING_SIZE = 18;
const RING_STROKE = 2;
const START = -Math.PI / 2;
const TURN = 2 * Math.PI;

function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return String(tokens);
}

function paint(color: string | undefined, current: string): string {
  switch (color) {
    case undefined:
    case "currentColor": return current;
    case "var(--foreground)": return token("foreground");
    case "var(--muted-foreground)": return token("muted-foreground");
    case "var(--status-warning)": return token("status-warning");
    case "var(--status-error)": return token("status-error");
    default: return color;
  }
}

export function ContextRing(props: ContextRingProps) {
  return (
    <Canvas
      testID={props.testID}
      accessibilityElementsHidden
      class={cx("size-[18px] shrink-0", props.className)}
      draw={(ctx, { width, height }) => {
        const stroke = Math.min(width, height) * RING_STROKE / RING_SIZE;
        if (stroke <= 0) return;
        const radius = (Math.min(width, height) - stroke) / 2;
        const current = paint(props.currentColor, token("foreground"));
        const fraction = Math.min(100, Math.max(0, props.percent)) / 100;

        ctx.lineWidth = stroke;
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = current;
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, radius, START, START + TURN);
        ctx.stroke();

        if (!(fraction > 0)) return;
        ctx.globalAlpha = 1;
        ctx.strokeStyle = paint(props.arcColor, current);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, radius, START, START + TURN * fraction);
        ctx.stroke();
      }}
    />
  );
}

export function ContextRailTooltipDetails(props: ContextRailTooltipDetailsProps) {
  const rowID = (row: string) => props.testID ? `${props.testID}-${row}` : undefined;

  return () => {
    const reading = props.contextReading;
    if (!reading?.sessionId || !reading.fill) return null;

    const { totalCost = null, ownCost = 0, subagentCost = 0 } = props.costRollup ?? {};
    const showTotal = totalCost !== null && totalCost > 0;
    const showBreakdown = props.showCostBreakdown && showTotal && Number.isFinite(totalCost);
    const used = reading.fill.state === "measured"
      ? t("contextUsage.tooltip.usedTokens", { tokens: formatTokens(reading.fill.totalTokens) })
      : t("contextUsage.compacted.description");

    return (
      <View testID={props.testID} class="mt-1 gap-0.5 border-t border-oc-edge pt-1 tabular-nums">
        <Text testID={rowID("used")} class={ROW}>{used}</Text>
        <Text testID={rowID("limit")} class={ROW}>
          {t("contextUsage.tooltip.contextLimit", { tokens: formatTokens(reading.limit) })}
        </Text>
        {showTotal ? (
          <Text testID={rowID("cost")} class={ROW}>
            {t("contextUsage.tooltip.cost", { cost: props.showCostBreakdown ? formatCost(totalCost) : formatMoney(totalCost) })}
          </Text>
        ) : null}
        {showBreakdown ? (
          <>
            <Text testID={rowID("session")} class={ROW}>
              {`${t("chat.workStatus.section.session")}: `}<Text style={{ writingDirection: "ltr" }}>{formatCost(ownCost)}</Text>
            </Text>
            <Text testID={rowID("subagents")} class={ROW}>
              {`${t("chat.workStatus.section.subagents")}: `}<Text style={{ writingDirection: "ltr" }}>{formatCost(subagentCost)}</Text>
            </Text>
          </>
        ) : null}
      </View>
    );
  };
}
