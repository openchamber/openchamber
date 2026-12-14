import { batch, signal, Text, View } from "nsh";
import type { ReceivedPage } from "@/lib/received-pages/api";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { PinField } from "./pin-field";
import { Spinner } from "./spinner";

export type PinPromptProps = {
  receivedId: string;
  centered?: boolean;
  onPage: (page: ReceivedPage) => void;
  onFailure: (error: Error) => void;
  openReceivedPage?: (receivedId: string, pin: string) => Promise<ReceivedPage>;
  isSharingTurnedOff?: (error: Error) => boolean;
  testID?: string;
};

export function PinPrompt(props: PinPromptProps) {
  const busy = signal(false);
  const error = signal<string | null>(null);
  const resets = signal(0);

  const submit = async (pin: string) => {
    if (busy()) return;
    batch(() => {
      busy.set(true);
      error.set(null);
    });
    const { receivedId, onPage, onFailure, openReceivedPage, isSharingTurnedOff } = props;
    let nextError: string | null = null;
    let retry = false;
    try {
      if (!openReceivedPage) {
        nextError = t("chat.sharedPage.openFailed");
        return;
      }
      const next = await openReceivedPage(receivedId, pin);
      onPage(next);
      if (next.pinRejected && next.status === "open") {
        nextError = t("chat.sharedPage.pin.wrong", { count: next.attemptsLeft ?? 0 });
        retry = true;
      }
    } catch (failure) {
      if (failure instanceof Error && isSharingTurnedOff?.(failure)) onFailure(failure);
      else nextError = t("chat.sharedPage.openFailed");
    } finally {
      batch(() => {
        busy.set(false);
        error.set(nextError);
        if (retry) resets.set(resets() + 1);
      });
    }
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const message = () => error() ?? t("chat.sharedPage.pin.hint");

  return (
    <View
      testID={props.testID}
      class={cx("flex-row min-w-0 flex-wrap items-center gap-x-2 gap-y-1", props.centered && "justify-center text-center")}
    >
      <PinField testID={id("field")} onComplete={(pin: string) => { void submit(pin); }} disabled={busy()} invalid={Boolean(error())} resetKey={resets()} />
      {busy() ? <Spinner testID={id("spinner")} class="size-3.5" /> : null}
      <Text
        testID={id("status")}
        role="text"
        accessibilityLabel={message()}
        accessibilityLiveRegion="polite"
        class={cx("shrink", error() ? "text-status-error" : "text-muted-foreground")}
      >
        {message()}
      </Text>
    </View>
  );
}
