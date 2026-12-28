import { Text, View } from "nsh";

import { autocompleteRowHeight } from "./autocomplete-overlay";
import { Icon, type IconName } from "../icon";
import { rowTooltip } from "../row-tooltip";
import type { Suggestion } from "./suggestions";
import type { Trigger } from "./triggers";

export const SIGIL_WIDTH: Record<Trigger["kind"], number> = { command: 5, skill: 8, snippet: 9, mention: 13, emoji: 4 };

const SUGGESTION_ICON = {
  file: "file-text",
  folder: "folder",
  command: "slash-commands-2",
  skill: "book-open",
  snippet: "file-text",
  agent: "robot-2",
  session: "chat-3",
  emoji: null,
} satisfies Record<Suggestion["kind"], IconName | null>;

export const TINT = {
  muted: "text-surface-muted-foreground",
  foreground: "text-surface-foreground",
  background: "text-surface-background",
};

export function FooterButton(props: { label: string; testID: string; icon: IconName; onPress: () => void; on?: boolean }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.on }}
      tooltip={rowTooltip(props.label)}
      onPress={props.onPress}
      class="size-6 items-center justify-center rounded-[7px] hover:bg-interactive-hover aria-pressed:bg-interactive-selection"
    >
      <Icon name={props.icon} class={props.on ? TINT.foreground : TINT.muted} />
    </View>
  );
}

export function SuggestionRow(props: { item: Suggestion; selected: boolean; onPick: () => void; onHover: () => void }) {
  const icon = SUGGESTION_ICON[props.item.kind];
  return (
    <View
      testID={`suggestion-${props.item.key}`}
      role="option"
      accessibilityState={{ selected: props.selected }}
      focusable={false}
      onPress={props.onPick}
      onMouseEnter={props.onHover}
      class={`flex-row items-center gap-2 rounded-[6px] px-2 ${props.selected ? "bg-interactive-selection" : ""}`}
      style={{ height: autocompleteRowHeight() }}
    >
      {icon ? <Icon name={icon} class={TINT.muted} /> : null}
      <Text class="shrink-0 text-[13px] leading-[18px] text-popover-foreground whitespace-nowrap">{props.item.label}</Text>
      {props.item.detail ? (
        <Text class="shrink text-[12px] leading-[18px] text-surface-muted-foreground whitespace-nowrap overflow-hidden">
          {props.item.detail}
        </Text>
      ) : null}
    </View>
  );
}
