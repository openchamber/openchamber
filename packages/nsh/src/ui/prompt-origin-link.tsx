import { computed, Text, View } from "nsh";

import { dominantTextDirection } from "@/lib/i18n/textDirection";
import type { PromptOrigin } from "@/lib/opencode/prompt-origin";

import { t } from "../lib/i18n";
import { TooltipContent } from "./tooltip";

export type PromptOriginLinkProps = {
  origin: PromptOrigin;
  liveTitle?: string;
  openSessionLink?: (sessionId: string, messageId: string | null) => void | Promise<void>;
  testID?: string;
};

const TITLE_SLOT = "\u0000";
const LINK = "min-w-0 shrink truncate py-0.5 cursor-pointer underline-offset-2 transition-colors hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none focus-visible:text-foreground";

export function PromptOriginLink(props: PromptOriginLinkProps) {
  const title = () => props.liveTitle ?? props.origin.title;
  const hasTitle = computed(() => Boolean(title()));
  const titleDirection = computed(() => dominantTextDirection(title()?.match(/\p{L}/u)?.[0]));
  const label = () => title() || t("chat.message.userText.promptedByUnknown");
  const parts = computed(() => t("chat.message.userText.promptedBy", { title: TITLE_SLOT }).split(TITLE_SLOT));
  const open = () => {
    void props.openSessionLink?.(props.origin.sessionID, null);
  };
  const button = () => (
    <Text
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      class={LINK}
      style={{ minHeight: 0, numberOfLines: 1, direction: titleDirection(), writingDirection: titleDirection() }}
      tooltip={hasTitle() ? <TooltipContent delay={500}><Text>{label()}</Text></TooltipContent> : undefined}
      onPress={open}
    >
      {label()}
    </Text>
  );
  return () => {
    if (!hasTitle()) return button();
    const [before, after] = parts();
    return (
      <View class="min-w-0 shrink flex-row items-center whitespace-pre">
        {before ? (
          <Text testID={props.testID && `${props.testID}-before`} class={`shrink-0 whitespace-pre${before.endsWith(" ") ? " me-[0.1875rem]" : ""}`}>
            {before}
          </Text>
        ) : null}
        {button()}
        {after ? <Text testID={props.testID && `${props.testID}-after`} class="shrink-0 whitespace-pre">{after}</Text> : null}
      </View>
    );
  };
}
