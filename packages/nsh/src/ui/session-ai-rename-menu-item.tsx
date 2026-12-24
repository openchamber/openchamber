import { Text, View } from "nsh";
import type { Component, JSX } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { SessionMenuItemHint } from "./session-menu-item-hint";

type ItemProps = {
  disabled: boolean;
  onSelect: () => void;
  class: string;
  accessibilityLabel: string;
  testID?: string;
  children: JSX.Element;
};

export type SessionAiRenameMenuItemProps = {
  sessionID: string;
  directory: string | null | undefined;
  open: boolean;
  Item: Component<ItemProps>;
  aiRenameAction?: {
    pending: boolean;
    disabled: boolean;
    hint: string;
    run: () => void;
  };
  testID?: string;
};

export function SessionAiRenameMenuItem(props: SessionAiRenameMenuItemProps) {
  const Item = props.Item;
  const label = () => t("sessions.aiRename.action");
  const disabled = () => props.aiRenameAction?.disabled ?? true;
  const pending = () => props.aiRenameAction?.pending ?? false;
  return (
    <SessionMenuItemHint
      testID={props.testID ? `${props.testID}-hint-trigger` : undefined}
      hint={props.aiRenameAction?.hint ?? t("sessions.aiRename.checking")}
    >
      <Item
        testID={props.testID}
        disabled={disabled()}
        onSelect={() => {
          if (!disabled()) props.aiRenameAction?.run();
        }}
        accessibilityLabel={label()}
        class="w-full"
      >
        <View class="me-1 size-3.5 shrink-0 items-center justify-center">
          <Icon
            name={pending() ? "loader-4" : "ai-generate-2"}
            class={pending() ? "size-3.5 animate-spin text-muted-foreground" : "size-[0.8125rem] text-muted-foreground"}
          />
        </View>
        <Text class="min-w-0 shrink">{label()}</Text>
      </Item>
    </SessionMenuItemHint>
  );
}
