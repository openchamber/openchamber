import type { ContextRailTooltipDetailsProps, ContextRingProps } from "./context-rail-usage";

type Frame = { id: string; width: number; direction: "ltr" | "rtl" };

export const contextRailUsageSession = "context-rail-usage-session";

export const contextRailRingStates: readonly (Frame & { props: ContextRingProps })[] = [
  { id: "context-rail-usage-ring-default", width: 40, direction: "ltr", props: { percent: 42, className: "size-4" } },
  { id: "context-rail-usage-ring-muted", width: 40, direction: "ltr", props: { percent: 42, className: "size-4", currentColor: "var(--muted-foreground)" } },
  { id: "context-rail-usage-ring-zero", width: 40, direction: "ltr", props: { percent: 0, className: "size-4" } },
  { id: "context-rail-usage-ring-negative", width: 40, direction: "ltr", props: { percent: -5, className: "size-4" } },
  { id: "context-rail-usage-ring-full", width: 40, direction: "ltr", props: { percent: 100, className: "size-4" } },
  { id: "context-rail-usage-ring-over", width: 40, direction: "ltr", props: { percent: 140, className: "size-4", arcColor: "var(--status-error)" } },
  { id: "context-rail-usage-ring-unknown", width: 40, direction: "ltr", props: { percent: NaN, className: "size-4" } },
  { id: "context-rail-usage-ring-rtl", width: 28, direction: "rtl", props: { percent: 82, className: "size-5", arcColor: "var(--status-warning)" } },
];

const measured = {
  sessionId: contextRailUsageSession,
  fill: { state: "measured", totalTokens: 28_600 },
  limit: 200_000,
} as const;
const compacted = { ...measured, fill: { state: "compacted" } } as const;
const ownCost = { totalCost: 4.1593, ownCost: 4.1593, subagentCost: 0 };
const recursiveCost = { totalCost: 4.842, ownCost: 4.1593, subagentCost: 0.6827 };

export const contextRailDetailStates: readonly (Frame & { props: ContextRailTooltipDetailsProps })[] = [
  { id: "context-rail-usage-details-rail", width: 320, direction: "ltr",
    props: { contextReading: measured, costRollup: ownCost } },
  { id: "context-rail-usage-details-breakdown", width: 320, direction: "ltr",
    props: { contextReading: measured, costRollup: recursiveCost, showCostBreakdown: true } },
  { id: "context-rail-usage-details-own-only", width: 320, direction: "ltr",
    props: { contextReading: measured, costRollup: ownCost, showCostBreakdown: true } },
  { id: "context-rail-usage-details-zero", width: 320, direction: "ltr",
    props: { contextReading: measured, costRollup: { totalCost: 0, ownCost: 0, subagentCost: 0 }, showCostBreakdown: true } },
  { id: "context-rail-usage-details-unavailable", width: 320, direction: "ltr",
    props: { contextReading: measured, showCostBreakdown: true } },
  { id: "context-rail-usage-details-missing", width: 320, direction: "ltr",
    props: { contextReading: { ...measured, fill: null }, costRollup: ownCost } },
  { id: "context-rail-usage-details-narrow", width: 170, direction: "ltr",
    props: { contextReading: compacted, costRollup: ownCost } },
  { id: "context-rail-usage-details-rtl", width: 320, direction: "rtl",
    props: { contextReading: compacted, costRollup: recursiveCost, showCostBreakdown: true } },
  { id: "context-rail-usage-details-millions", width: 320, direction: "ltr",
    props: {
      contextReading: { ...measured, fill: { state: "measured", totalTokens: 1_230_000 }, limit: 2_000_000 },
      costRollup: { totalCost: 0.0012, ownCost: 0.0012, subagentCost: 0 },
    } },
  { id: "context-rail-usage-details-small", width: 320, direction: "ltr",
    props: { contextReading: { ...measured, fill: { state: "measured", totalTokens: 120 } } } },
];
