import { effect, signal, Text } from "nsh";

import { locale, t } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { toolRowText } from "./tool-row-text";

export function ToolDuration(props: { start: number; end?: number; value?: string }) {
  const now = signal(Date.now());
  effect(() => {
    if (props.value !== undefined || props.end !== undefined) return;
    const timer = setInterval(() => now.set(Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const value = () => {
    if (props.value !== undefined) return props.value;
    const elapsed = Math.max(0, (props.end ?? now()) - props.start);
    const seconds = Math.floor(elapsed / 1000);
    if (seconds >= 3600) return t("common.duration.hoursMinutesCompact", { hours: Math.floor(seconds / 3600), minutes: Math.floor(seconds / 60) % 60 });
    if (seconds >= 60) return t("common.duration.minutesSecondsCompact", { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
    const amount = props.end === undefined ? seconds : formatNumberToLocaleString(Math.max(0.1, elapsed / 1000), locale(), {
      minimumFractionDigits: 1, maximumFractionDigits: 1,
    });
    return t("common.duration.secondsCompact", { seconds: amount });
  };
  return <Text class={`shrink-0 tabular-nums text-muted-foreground ${toolRowText()}`}>{value()}</Text>;
}
