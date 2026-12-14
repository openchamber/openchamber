import { Text, View } from "nsh";
import type { SessionMentionChip } from "@/lib/messages/sessionMentionChip";
import type { SessionLinkTarget } from "@/lib/sessionLinks";

import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type SessionMentionChipButtonProps = {
  chip: SessionMentionChip;
  target: SessionLinkTarget;
  openSessionLink?: (sessionId: string, messageId: string | null) => void;
  testID?: string;
};

const CHIP =
  "mx-px max-w-full flex-row items-center gap-1 self-start h-[16px] rounded-md border border-oc-edge bg-background/50 px-1.5 text-[12.25px] leading-[12.25px] text-foreground hover:border-foreground/40";

export function SessionMentionChipButton(props: SessionMentionChipButtonProps) {
  return () => (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.chip.label}
      accessibilityHint={props.chip.title}
      tooltip={<TooltipContent>{props.chip.title}</TooltipContent>}
      onPress={() => props.openSessionLink?.(props.target.sessionId, props.target.messageId)}
      class={CHIP}
    >
      <Icon testID={props.testID ? `${props.testID}-icon` : undefined} name={props.chip.icon} class="size-[13.5px] shrink-0" />
      <Text testID={props.testID ? `${props.testID}-label` : undefined} class="min-w-0 shrink truncate leading-[18px]">
        {props.chip.label}
      </Text>
    </View>
  );
}
