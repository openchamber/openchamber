import { effect, signal, Text, View } from "nsh";

import type { UsageProviderGroup } from "@/components/usage/usageGroups";
import type { TimeFormatPreference } from "@/stores/useUIStore";
import type { UsageWindow } from "@/types";

import { cx } from "./class-names";
import { QuotaProviderLogo } from "./quota-provider-logo";

type DisplayMode = "usage" | "remaining";

export type UsageProviderCardsProps = {
  groups: UsageProviderGroup[];
  displayMode: DisplayMode;
  timeFormatPreference: TimeFormatPreference;
  className?: string;
  resetDisplay?: "absolute" | "relative";
  formatQuotaWindowValueLabel?: (window: UsageWindow, percent: number | null, mode: DisplayMode) => string;
  formatQuotaResetLabel?: (resetAt: number | null, fallback: string | null | undefined, timeFormat: TimeFormatPreference, providerId: string) => string;
  formatQuotaResetRelative?: (resetAt: number | null, now: number) => string | null;
  testID?: string;
};

const MINUTE_MS = 60_000;

const windowValueClass = (window: UsageWindow): string => {
  const usedPercent = window.usedPercent;
  if (usedPercent === null || usedPercent === undefined || !Number.isFinite(usedPercent)) return "text-foreground";
  if (usedPercent >= 80) return "text-status-error";
  if (usedPercent >= 50) return "text-status-warning";
  return "text-foreground";
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function UsageProviderCards(props: UsageProviderCardsProps) {
  const now = signal(Date.now());
  effect(() => {
    if (props.resetDisplay !== "relative") return;
    now.set(Date.now());
    const timer = setInterval(() => now.set(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  });
  const id = props.testID;

  return () => (
    <View testID={id} class={cx("flex-col gap-1.5", props.className)}>
      {props.groups.map((group) => (
        <View testID={part(id, `group-${group.providerId}`)} class="min-w-0 rounded-xl bg-foreground/[0.03] p-2.5">
          <View class="min-w-0 flex-row items-center gap-2">
            <QuotaProviderLogo providerId={group.providerId} className="size-4 shrink-0" />
            <Text class="min-w-0 flex-1 truncate text-[13.5px] font-medium leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{group.providerName}</Text>
            {group.planLabel ? <Text class="shrink-0 text-[12px] capitalize leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{group.planLabel}</Text> : null}
            {group.accountLabel ? (
              <Text class="min-w-0 truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" tooltip={<Text>{group.accountLabel}</Text>}>
                {group.accountLabel}
              </Text>
            ) : null}
            {group.status && group.rows.length === 0 ? (
              <Text class="shrink-0 truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{group.status}</Text>
            ) : null}
          </View>
          {group.rows.length > 0 ? (
            <View class="mt-1.5 flex-col gap-1">
              {group.rows.map((row) => {
                const displayPercent = props.displayMode === "remaining" ? row.window.remainingPercent : row.window.usedPercent;
                const metricLabel = props.formatQuotaWindowValueLabel?.(row.window, displayPercent, props.displayMode) ?? row.window.valueLabel ?? "";
                const fallback = row.window.resetAfterFormatted ?? row.window.resetAtFormatted;
                const relative = props.resetDisplay === "relative" ? props.formatQuotaResetRelative?.(row.window.resetAt, now()) ?? null : null;
                const resetLabel =
                  relative ??
                  (props.formatQuotaResetLabel?.(row.window.resetAt, fallback, props.timeFormatPreference, group.providerId) ?? (row.window.resetAt ? "" : fallback ?? ""));
                return (
                  <View testID={part(id, `row-${group.providerId}-${row.key}`)} class="min-w-0 flex-row items-baseline justify-between gap-3">
                    <View class="min-w-0 flex-1 flex-row items-baseline gap-1.5">
                      <Text class="shrink-0 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                        {row.subtitle ? `${row.subtitle} · ${row.label}` : row.label}
                      </Text>
                      {resetLabel ? <Text class="min-w-0 truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{resetLabel}</Text> : null}
                    </View>
                    <Text class={cx("shrink-0 text-[13.5px] font-semibold leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] tabular-nums", windowValueClass(row.window))}>
                      {metricLabel === "-" ? "" : metricLabel}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
          {group.status && group.rows.length > 0 ? <Text class="mt-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{group.status}</Text> : null}
        </View>
      ))}
    </View>
  );
}
