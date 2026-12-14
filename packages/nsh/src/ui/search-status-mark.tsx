import { cleanup, computed, effect, keymap, platform, signal, Text, View } from "nsh";

import type { ContentSearchStatus } from "@/hooks/useConversationSearch";
import { searchScopeQuery, type SearchScope } from "@/lib/search/omniQuery";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type SearchStatusMarkProps = {
  status: ContentSearchStatus;
  scope?: SearchScope;
  failureText?: string | null;
  testID?: string;
};

function FailureMark(props: { text: string; testID?: string }) {
  const touch = platform.idiom === "phone" || platform.idiom === "pad";
  const open = signal(false);
  let held = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(timer);
    timer = undefined;
    held = false;
    open.set(false);
  };
  cleanup(() => clearTimeout(timer));
  effect(() => {
    if (open()) return keymap.bind("escape", close, { when: "always" });
  });

  return (
    <View
      testID={props.testID}
      class="size-6 shrink-0 items-center justify-center"
      accessible
      role="text"
      accessibilityLabel={props.text}
      accessibilityLiveRegion="polite"
      focusable={false}
      delayLongPress={touch ? 600 : undefined}
      onLongPress={touch ? () => {
        clearTimeout(timer);
        held = true;
        open.set(true);
      } : undefined}
      onPressUp={touch ? () => {
        if (!held) return;
        held = false;
        timer = setTimeout(close, 1600);
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="bottom"
          sideOffset={4}
          open={open()}
          onOpenChange={(shown) => {
            if (!held && timer === undefined) open.set(shown);
          }}
        >
          <Text>{props.text}</Text>
        </TooltipContent>
      }
    >
      <Icon testID={props.testID ? `${props.testID}-icon` : undefined} name="error-warning" class="size-3.5 text-status-error" />
    </View>
  );
}

export function SearchStatusMark(props: SearchStatusMarkProps) {
  const text = computed(() => {
    const status = props.status;
    const indexFailed = status.kind === "failed";
    const searchFailed = status.kind === "error" || (status.kind === "ready" && status.pageError);
    if (!indexFailed && !searchFailed) return null;
    if (props.failureText !== undefined) return props.failureText;
    const messagesOnly = searchScopeQuery(props.scope ?? "everything").searchIn === "messages";
    return indexFailed
      ? t(messagesOnly ? "search.omni.status.failedMessagesOnly" : "search.omni.status.failed")
      : t(messagesOnly ? "search.omni.status.errorMessagesOnly" : "search.omni.status.error");
  });

  return (
    <If when={Boolean(text())}>
      <FailureMark text={text() ?? ""} testID={props.testID} />
    </If>
  );
}
