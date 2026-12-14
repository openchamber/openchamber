import { cleanup, effect, inputModality, keymap, signal, Text, View } from "nsh";
import type { GestureResponderEvent } from "nsh";

import type { activateGiftReset as activateGiftResetRequest, QuotaGiftResetType } from "@/lib/quota/fetchQuota";
import type { QuotaMachine, useQuotaStore } from "@/stores/useQuotaStore";
import type { QuotaProviderId, UsageWindow } from "@/types";

import { t } from "../lib/i18n";
import { formatDateTimeForPreference } from "../lib/timeFormat";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type UsageGiftResetButtonProps = {
  window: UsageWindow;
  providerId: QuotaProviderId;
  machine: QuotaMachine;
  activateGiftReset?: typeof activateGiftResetRequest;
  fetchProviderQuota?: ReturnType<typeof useQuotaStore.getState>["fetchProviderQuota"];
  pending?: boolean;
  defaultTooltipOpen?: boolean;
  testID?: string;
};

function giftResetTypeForWindow(windowSeconds: number | null): QuotaGiftResetType | undefined {
  if (windowSeconds === 5 * 60 * 60) return "FIVE_HOUR";
  if (windowSeconds === 7 * 24 * 60 * 60) return "WEEK";
  return undefined;
}

const URGENT_MS = 60 * 60 * 1000;
const FRESH_REMAINING_PERCENT = 95;
const LONG_PRESS_MS = 600;
const TOOLTIP_LINGER_MS = 1600;
const LONG_PRESS_MOVE_TOLERANCE = 10;
const WARNING = "bg-status-warning/15 text-status-warning hover:bg-status-warning/25 hover:text-status-warning";
const SUCCESS = "bg-status-success/15 text-status-success hover:bg-status-success/25 hover:text-status-success";

export function UsageGiftResetButton(props: UsageGiftResetButtonProps) {
  const pending = signal(false);
  const tooltipOpen = signal(props.defaultTooltipOpen === true);
  let start: { identifier: number; pageX: number; pageY: number } | undefined;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let held = false;

  const busy = () => pending() || props.pending === true;
  const notNeeded = () => {
    const { remainingPercent, usedPercent } = props.window;
    const remaining = remainingPercent ?? (usedPercent != null ? 100 - usedPercent : null);
    return remaining !== null && Math.round(remaining) >= FRESH_REMAINING_PERCENT;
  };
  const notNeededLabel = () => t("settings.usage.page.window.giftResetNotNeeded");
  const part = (name: string) => props.testID === undefined ? undefined : `${props.testID}-${name}`;

  effect(() => {
    if (!tooltipOpen()) return;
    return keymap.bind("escape", () => tooltipOpen.set(false), { when: "always", overFocused: true });
  });
  cleanup(() => {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
  });

  const stopHold = () => {
    clearTimeout(openTimer);
    start = undefined;
  };
  const beginTouch = (event: GestureResponderEvent) => {
    if (event.pointerType === "mouse") return;
    stopHold();
    clearTimeout(closeTimer);
    start = event;
    openTimer = setTimeout(() => {
      held = true;
      tooltipOpen.set(true);
    }, LONG_PRESS_MS);
  };
  const moveTouch = (event: GestureResponderEvent) => {
    if (start?.identifier === event.identifier &&
        (Math.abs(event.pageX - start.pageX) > LONG_PRESS_MOVE_TOLERANCE ||
         Math.abs(event.pageY - start.pageY) > LONG_PRESS_MOVE_TOLERANCE)) stopHold();
  };
  const endTouch = (event: GestureResponderEvent) => {
    if (event.pointerType === "mouse") return;
    stopHold();
    if (held) {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        held = false;
        tooltipOpen.set(false);
      }, TOOLTIP_LINGER_MS);
    }
  };

  const activate = async () => {
    if (held) {
      held = false;
      return;
    }
    const { providerId, machine, window: usage, activateGiftReset, fetchProviderQuota } = props;
    const gift = usage.giftReset;
    const resetType = giftResetTypeForWindow(usage.windowSeconds);
    if (!gift || !resetType || busy() || notNeeded()) return;
    tooltipOpen.set(false);
    pending.set(true);
    try {
      if (!activateGiftReset) throw new Error();
      await activateGiftReset(providerId, gift.recordId, resetType, gift.grantType, { machine });
      toast.success(t("settings.usage.page.window.giftResetActivated"));
      void fetchProviderQuota?.(providerId, false, machine);
    } catch (error) {
      toast.error(t("settings.usage.page.window.giftResetActivateFailed"), {
        description: error instanceof Error ? error.message : "",
      });
    } finally {
      pending.set(false);
    }
  };

  return () => {
    const gift = props.window.giftReset;
    if (!gift || !giftResetTypeForWindow(props.window.windowSeconds)) return null;
    const urgency = gift.expireAt - Date.now() < URGENT_MS ? WARNING : SUCCESS;
    const expiry = () => t("settings.usage.page.window.giftResetExpires", {
      time: formatDateTimeForPreference(gift.expireAt, "auto", { dateStyle: "medium", timeStyle: "short" }),
    });
    return (
      <View
        testID={part("trigger")}
        class="self-start shrink-0 flex-row"
        onFocusIn={() => { if (inputModality() !== "pointer") tooltipOpen.set(true); }}
        onFocusOut={() => tooltipOpen.set(false)}
        onTouchStartCapture={beginTouch}
        onTouchMoveCapture={moveTouch}
        onTouchEndCapture={endTouch}
        onTouchCancelCapture={endTouch}
        tooltip={
          <TooltipContent testID={part("tooltip")} open={tooltipOpen()} delay={0} onOpenChange={tooltipOpen.set}>
            <Text>{`${expiry()}${notNeeded() ? "." : ""}`}</Text>
            {notNeeded() ? <Text>{notNeededLabel()}</Text> : null}
          </TooltipContent>
        }
      >
        <Button
          testID={props.testID}
          variant="ghost"
          size="xs"
          class={`size-6 p-0 ${urgency} ${FOCUS_FILL}`}
          onPress={() => void activate()}
          disabled={busy() || notNeeded()}
          accessibilityLabel={`${t("settings.usage.page.window.giftResetAria")}${notNeeded() ? `. ${notNeededLabel()}` : ""}`}
        >
          <Icon testID={part(busy() ? "spinner" : "gift")} name={busy() ? "loader-4" : "gift"} class={busy() ? "size-3.5 animate-spin" : "size-3.5"} />
        </Button>
      </View>
    );
  };
}
