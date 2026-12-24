import { computed, effect, inputModality, keymap, platform, signal, Text, View, windowSize } from "nsh";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { clockStep } from "./clock";
import { Icon } from "./icon";
import { plainToast as toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type WorkStatusWarmingToggleProps = {
  sessionId: string | null;
  directory: string | null;
  enabled?: boolean;
  warmUntil?: number | null;
  warmingSupported?: boolean;
  parentID?: string | null;
  setSessionWarm?: (sessionId: string, directory: string, warm: boolean) => Promise<void>;
  testID?: string;
};

const minutes = new NumberFormat("en", { useGrouping: false });
const seconds = new NumberFormat("en", { minimumIntegerDigits: 2, useGrouping: false });
const needsKeyboardHint = platform.os === "macos" || platform.os === "ios";

function warmingText(warmUntil: number | null | undefined, now: number) {
  if (warmUntil === undefined) return t("chat.workStatus.warming.off");
  if (warmUntil === null) return t("chat.workStatus.warming.waiting");
  if (warmUntil <= now) return t("chat.workStatus.warming.expired");
  const left = Math.ceil((warmUntil - now) / 1000);
  const time = `${minutes.format(Math.floor(left / 60))}:${seconds.format(left % 60)}`;
  return t("chat.workStatus.warming.remaining", { time });
}

function WarmingButton(props: WorkStatusWarmingToggleProps) {
  const open = signal(false);
  const warmed = () => props.warmUntil !== undefined;
  const tick = clockStep(() => open() && props.warmUntil !== undefined && props.warmUntil !== null, "second");
  const now = computed(() => {
    tick();
    open();
    return Date.now();
  });
  const description = () => warmingText(props.warmUntil, now());
  const tooltipTextWidth = () => Math.min(254, Math.max(1, (windowSize().width || 304) - 50));

  effect(() => {
    if (!open()) return;
    return keymap.bind({ escape: () => open.set(false) }, { when: "always" });
  });

  const toggle = async () => {
    open.set(false);
    const { sessionId, directory, setSessionWarm } = props;
    if (!sessionId || !directory || !setSessionWarm) return;
    const failure = t("sessions.warming.toggleFailed");
    try {
      await setSessionWarm(sessionId, directory, !warmed());
    } catch {
      toast.error(failure);
    }
  };

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={t(warmed() ? "chat.workStatus.warming.turnOff" : "chat.workStatus.warming.turnOn")}
      accessibilityState={{ pressed: warmed() }}
      accessibilityDescription={open() ? description() : undefined}
      class={`size-5 shrink-0 items-center justify-center rounded transition-colors focus-visible:bg-interactive-hover ${warmed() ? "text-primary-text" : "text-muted-foreground hover:text-foreground"}`}
      onPress={() => void toggle()}
      onFocus={needsKeyboardHint ? () => {
        if (inputModality() === "keyboard") open.set(true);
      } : undefined}
      onBlur={needsKeyboardHint ? () => open.set(false) : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          open={open()}
          onOpenChange={open.set}
          delay={300}
          side="top"
          sideOffset={4}
          class="max-w-[280px] whitespace-normal break-words text-start"
        >
          {open() ? <Text style={{ maxWidth: tooltipTextWidth() }}>{description()}</Text> : null}
        </TooltipContent>
      }
    >
      <Icon name={warmed() ? "fire-fill" : "fire"} class="size-[0.8125rem]" />
    </View>
  );
}

export function WorkStatusWarmingToggle(props: WorkStatusWarmingToggleProps) {
  return () => props.enabled && props.sessionId && props.directory && props.warmingSupported !== false && !props.parentID
    ? <WarmingButton {...props} />
    : null;
}
