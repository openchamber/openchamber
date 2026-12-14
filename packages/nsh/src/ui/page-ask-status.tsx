import { computed, Text, View } from "nsh";

import { direction, t } from "../lib/i18n";
import { waitingBlink } from "./clock";
import { TooltipContent } from "./tooltip";

type PageAskStatusProps = {
  ask: { kind: string; undelivered?: boolean };
  answeredSummary: string | undefined;
  class?: string;
  testID?: string;
};

function statusLabel({ ask, answeredSummary }: PageAskStatusProps) {
  if (answeredSummary !== undefined) {
    return t("chat.htmlRender.answered", { summary: answeredSummary.trim().replace(/\s*\n\s*/g, " · ") });
  }
  switch (ask.kind) {
    case "waiting": return t("chat.htmlRender.waiting");
    case "answered-in-chat": return t("chat.htmlRender.answeredInChat");
    case "chat-sent-earlier": return t("chat.htmlRender.chatSentEarlier");
    case "declined": return t("chat.htmlRender.declined");
    case "unanswered": return t("chat.htmlRender.unanswered");
    case "not-drawn": return t("chat.htmlRender.notDrawn");
    default: return "";
  }
}

export function PageAskStatus(props: PageAskStatusProps) {
  const status = computed(() => statusLabel(props));
  const waiting = () => props.ask.kind === "waiting" && props.answeredSummary === undefined;
  const dim = waitingBlink(waiting);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <If when={status()}>
      <View
        testID={props.testID}
        class={`flex-row items-center gap-1.5 text-[12.5px] leading-[18px] text-muted-foreground antialiased ${props.class ?? "mt-1"}`}
        style={{ direction: direction() }}
      >
        <If when={waiting()}>
          <View
            testID={id("dot")}
            accessibilityElementsHidden
            class={`size-1.5 shrink-0 rounded-full bg-primary-base ${dim() ? "opacity-40" : ""}`}
          />
        </If>
        <View
          testID={id("label")}
          class="min-w-0 shrink"
          tooltip={<TooltipContent testID={id("tooltip")} delay={500}><Text>{status()}</Text></TooltipContent>}
        >
          <Text class="truncate">{status()}</Text>
        </View>
        <If when={props.ask.undelivered}>
          <Text testID={id("suffix")} class="shrink-0 whitespace-nowrap">{`· ${t("chat.htmlRender.undelivered")}`}</Text>
        </If>
      </View>
    </If>
  );
}
