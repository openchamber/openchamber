import { cleanup, computed, effect, signal, Text, View } from "nsh";

import type { QuotaProviderId, UsageWindow } from "@/types";

import { t } from "../lib/i18n";
import { Checkbox } from "./checkbox";
import { UsageGiftResetButton } from "./usage-gift-reset-button";
import { UsageProgressBar } from "./usage-progress-bar";

type DisplayMode = "usage" | "remaining";
type ResetDisplay = "absolute" | "relative";

export type UsageCardFormat = {
  valueLabel: (window: UsageWindow, percent: number | null, mode: DisplayMode) => string;
  resetLabel: (resetAt: number | null, fallback: string | null | undefined, providerId?: QuotaProviderId) => string;
  resetDuration: (resetAt: number | null, now: number) => string | null;
  windowLabel: (title: string) => string;
};

export type UsageCardProps = {
  title: string;
  window: UsageWindow;
  subtitle?: string | null;
  showToggle?: boolean;
  toggleEnabled?: boolean;
  toggleDisabled?: boolean;
  onToggle?: (enabled: boolean) => void;
  providerId?: QuotaProviderId;
  showGiftReset?: boolean;
  machine?: string | null;
  displayMode?: DisplayMode;
  resetDisplay?: ResetDisplay;
  format?: UsageCardFormat;
  testID?: string;
};

const MINUTE_MS = 60_000;
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

const PLAIN_FORMAT: UsageCardFormat = {
  valueLabel: () => "",
  resetLabel: () => "",
  resetDuration: () => null,
  windowLabel: (title) => title,
};

export function UsageCard(props: UsageCardProps) {
  const now = signal(Date.now());
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  effect(() => {
    stop();
    if (props.resetDisplay !== "relative") return;
    now.set(Date.now());
    timer = setInterval(() => now.set(Date.now()), MINUTE_MS);
  });
  cleanup(stop);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const format = () => props.format ?? PLAIN_FORMAT;
  const mode = () => props.displayMode ?? "usage";
  const displayPercent = () => mode() === "remaining" ? props.window.remainingPercent : props.window.usedPercent;
  const measured = computed(() => displayPercent() !== null);
  const percentLabel = () => format().valueLabel(props.window, displayPercent(), mode());
  const resetText = () => {
    const { resetAt, resetAfterFormatted, resetAtFormatted } = props.window;
    const duration = props.resetDisplay === "relative" ? format().resetDuration(resetAt, now()) : null;
    if (duration) return t("settings.usage.card.resetsIn", { duration });
    const label = format().resetLabel(resetAt, resetAfterFormatted ?? resetAtFormatted, props.providerId);
    return label ? t("settings.usage.card.resetsAt", { time: label }) : "";
  };
  const giftProvider = computed(() => props.showGiftReset ? props.providerId : undefined);

  return (
    <View testID={props.testID} class="py-3">
      <View class="flex-row items-center justify-between gap-3">
        <View class="min-w-0 flex-1 flex-row items-center gap-2">
          {props.showToggle ? (
            <Checkbox
              testID={part("toggle")}
              checked={props.toggleEnabled ?? false}
              disabled={props.toggleDisabled ?? false}
              onChange={(checked: boolean) => props.onToggle?.(checked)}
              ariaLabel={t("settings.usage.page.options.showInWorkStatusAria")}
            />
          ) : null}
          <View class="min-w-0 flex-col">
            <Text testID={part("title")} class={`${LABEL} truncate text-foreground`}>{format().windowLabel(props.title)}</Text>
            {props.subtitle ? <Text class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.subtitle}</Text> : null}
          </View>
        </View>
        <View class="flex-row items-center justify-end gap-1">
          {((providerId) => providerId ? (
            <UsageGiftResetButton window={props.window} providerId={providerId} machine={props.machine ?? null} />
          ) : null)(giftProvider())}
          <Text testID={part("value")} class={`${LABEL} tabular-nums text-foreground`}>{percentLabel() === "-" ? "" : percentLabel()}</Text>
        </View>
      </View>
      {measured() ? (
        <View testID={part("bar")} class="mt-2.5">
          <UsageProgressBar testID={part("meter")} percent={displayPercent()} tonePercent={props.window.usedPercent} class="h-1.5" />
          <View class="mt-1 flex-row items-center justify-between">
            <Text class={MICRO}>{resetText()}</Text>
            <Text class={MICRO}>{t(mode() === "remaining" ? "settings.usage.card.bar.remaining" : "settings.usage.card.bar.used")}</Text>
          </View>
        </View>
      ) : resetText() ? (
        <Text testID={part("reset")} class={`mt-1 ${MICRO}`}>{resetText()}</Text>
      ) : null}
    </View>
  );
}
