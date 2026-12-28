import { Text, View } from "nsh";
import type { SessionMentionChip } from "@/lib/messages/sessionMentionChip";
import type { SessionLinkTarget } from "@/lib/sessionLinks";

import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type SessionMentionChipButtonProps = {
  chip: SessionMentionChip;
  target: SessionLinkTarget;
  openSessionLink?: (sessionId: string, messageId: string | null) => void;
  fontSize?: number;
  testID?: string;
};

const CHIP =
  "mx-px max-w-full flex-row items-center gap-1 self-start h-[1rem] rounded-md border border-oc-edge bg-background/50 px-1.5 text-[12.25px] leading-[12.25px] text-foreground hover:border-foreground/40";

export function SessionMentionChipButton(props: SessionMentionChipButtonProps) {
  const em = (count: number) => (props.fontSize === undefined ? undefined : props.fontSize * 0.875 * count);
  return () => (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.chip.label}
      accessibilityHint={props.chip.title}
      tooltip={<TooltipContent>{props.chip.title}</TooltipContent>}
      onPress={() => props.openSessionLink?.(props.target.sessionId, props.target.messageId)}
      class={CHIP}
      style={{ height: em(1.3) }}
    >
      <Icon testID={props.testID ? `${props.testID}-icon` : undefined} name={props.chip.icon} class={props.fontSize === undefined ? "size-[0.84375rem] shrink-0" : `size-[${em(1.1)}px] shrink-0`} />
      <Text testID={props.testID ? `${props.testID}-label` : undefined} class="min-w-0 shrink truncate leading-[18px]" style={{ fontSize: em(1), lineHeight: em(1.5) }}>
        {props.chip.label}
      </Text>
    </View>
  );
}
