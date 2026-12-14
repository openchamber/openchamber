import { effect, Image, platform, signal, Text, View } from "nsh";

import { timerMinutesLeft, waitOrigin, waitSubject } from "@/components/chat/waitPresentation";
import { useExtensionWaitsStore } from "@/sync/extension-waits";
import type { ExtensionWait } from "@/sync/extension-waits";
import { t, translate } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { ClockPaused, clockStep } from "./clock";
import { icons } from "./icons";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type ExtensionWaitStripProps = {
  sessionId: string | null;
  stopExtensionWaits?: (sessionId: string) => Promise<void>;
  now?: number;
  testID?: string;
};

const NO_WAITS: readonly ExtensionWait[] = [];
const MINUTE_MS = 60_000;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function ExtensionWaitStrip(props: ExtensionWaitStripProps) {
  const waits = select(useExtensionWaitsStore, ({ bySession }) =>
    props.sessionId ? bySession.get(props.sessionId) ?? NO_WAITS : NO_WAITS,
  );
  const shown = memo(() => waits().find((wait) => wait.status === "waking") ?? waits()[0]);
  const paused = ClockPaused();
  const ticking = () => {
    const wait = shown();
    return props.now === undefined && !paused && wait?.source === "timer" && wait.status === "waiting";
  };
  const step = clockStep(ticking, "second");
  const now = signal(Date.now());
  effect(() => {
    if (!ticking()) return;
    step();
    const next = Date.now();
    now.update((current) => Math.floor(current / MINUTE_MS) === Math.floor(next / MINUTE_MS) ? current : next);
  });

  const title = () => waits().map((wait) => [waitSubject(wait, translate), waitOrigin(wait)].filter(Boolean).join(" · ")).join("\n");
  const handleStop = async () => {
    const wait = shown();
    if (!wait) return;
    try {
      await props.stopExtensionWaits?.(wait.sessionID);
    } catch (error) {
      console.warn("[extension-waits] failed to stop waiting", error);
      toast.error(t("chat.extensionWait.toast.stopFailed"));
    }
  };

  const renderStrip = (current: () => ExtensionWait) => {
    const details = memo(() => {
      const wait = current();
      const minutes = wait.status === "waiting" ? timerMinutesLeft(wait, props.now ?? now()) : undefined;
      const more = waits().length - 1;
      return [
        waitOrigin(wait),
        minutes === undefined ? undefined : t("chat.waits.remaining", { minutes }),
        wait.status === "waking" ? t("chat.extensionWait.status.waking") : undefined,
        more > 0 ? `+${more}` : undefined,
      ].filter(Boolean).join(" · ");
    });

    return (
      <View
        testID={props.testID}
        class={`flex-row min-w-0 items-center gap-2 border-b border-oc-edge ps-3 pe-1.5 ${touch ? "h-10" : "h-8"}`}
        role="group"
        accessibilityLiveRegion="polite"
        accessibilityDescription={title()}
        tooltip={<TooltipContent><Text>{title()}</Text></TooltipContent>}
      >
        <Image src={icons.timer} accessibilityElementsHidden class="size-3.5 shrink-0 tint-current text-muted-foreground" />
        <Text class="min-w-0 flex-1 truncate text-[14px] leading-[20px] text-foreground">
          {t("chat.extensionWait.title", { title: waitSubject(current(), translate) })}
          {details() ? <Text class="text-muted-foreground">{` · ${details()}`}</Text> : null}
        </Text>
        <Button
          testID={props.testID ? `${props.testID}-stop` : undefined}
          variant="ghost"
          size="sm"
          onPress={() => void handleStop()}
          class={`shrink-0 text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-interactive-hover ${touch ? "min-h-9" : ""}`}
          label={t("chat.extensionWait.actions.stop")}
        />
      </View>
    );
  };

  return <If when={shown()}>{renderStrip}</If>;
}
