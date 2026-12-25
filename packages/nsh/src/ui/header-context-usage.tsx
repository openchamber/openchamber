import { Text, token, View } from "nsh";
import { formatCost } from "@/components/chat/work-status/subagentCost";
import { shownContextModes } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { cx } from "./class-names";
import { ContextRailTooltipDetails, ContextRing } from "./context-rail-usage";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { t } from "../lib/i18n";

const UNKNOWN_PERCENT = "—";

export type HeaderContextFill = { state: "measured"; totalTokens: number } | { state: "compacted" } | null;

export type HeaderContextReading = {
  sessionId: string | null;
  fill: HeaderContextFill;
  limit: number;
};

export type UsageTone = "safe" | "warn" | "critical";

export type HeaderContextUsageProps = {
  buttonClass: string;
  reading?: HeaderContextReading;
  directory?: string | null;
  totalCost?: number | null;
  usageTone?: (percent: number | null) => UsageTone;
  testID?: string;
};

const TONE_TOKEN = {
  safe: "muted-foreground",
  warn: "status-warning",
  critical: "status-error",
} as const satisfies Record<UsageTone, string>;

const defaultUsageTone = (percent: number | null): UsageTone => {
  if (percent === null) return "safe";
  if (percent >= 80) return "critical";
  if (percent >= 50) return "warn";
  return "safe";
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function HeaderContextUsage(props: HeaderContextUsageProps) {
  const directoryKey = () => (props.directory ? normalizeContextPanelDirectoryKey(props.directory) : "");
  const contextShown = () =>
    useUIStore((state) => directoryKey() !== "" && shownContextModes(state.contextPanelByDirectory[directoryKey()], state.contextSurfaceZones).has("context"));
  const cardShowsContext = () => useUIStore((state) => state.workStatusPanelVisible && !state.workStatusHiddenSections.includes("session"));
  const cost = () => {
    const total = props.totalCost ?? null;
    return total === null || !Number.isFinite(total) || total <= 0 ? "" : ` · ${formatCost(total)}`;
  };

  return () => {
    const reading = props.reading;
    const fill = reading?.fill ?? null;
    if (!reading?.sessionId || !fill || cardShowsContext()) return null;
    const percent = fill.state === "measured" ? (fill.totalTokens / reading.limit) * 100 : null;
    const tone = percent === null ? null : (props.usageTone ?? defaultUsageTone)(Math.round(percent));
    const arcColor = tone === null ? undefined : token(TONE_TOKEN[tone]);
    const open = () => {
      const key = directoryKey();
      if (key) useUIStore.getState().openContextSurface(key, "context");
    };
    return (
      <Tooltip
        side="bottom"
        content={
          <View class="gap-0.5">
            {contextShown() ? null : <Text>{t("chat.workStatus.action.openContext")}</Text>}
            <ContextRailTooltipDetails showCostBreakdown />
          </View>
        }
      >
        <TooltipPressable
          testID={props.testID}
          role="button"
          accessibilityLabel={t("contextUsage.aria.label")}
          accessibilityState={{ pressed: contextShown() }}
          onPress={directoryKey() ? open : undefined}
          class={cx(props.buttonClass, "w-auto flex-row gap-1.5 px-1 tabular-nums", contextShown() && "text-foreground")}
        >
          <ContextRing percent={percent ?? 0} arcColor={arcColor} currentColor={contextShown() ? "var(--foreground)" : "var(--muted-foreground)"} className="size-4" />
          <Text testID={part(props.testID, "value")} class="whitespace-nowrap text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" style={{ writingDirection: "ltr" }}>
            {percent === null ? UNKNOWN_PERCENT : `${Math.min(percent, 999).toFixed(1)}%`}
            {cost() ? <Text class="text-muted-foreground">{cost()}</Text> : null}
          </Text>
        </TooltipPressable>
      </Tooltip>
    );
  };
}
