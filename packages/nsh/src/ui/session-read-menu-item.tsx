import { platform, Text } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { SessionMenuItemHint } from "./session-menu-item-hint";

type ItemProps = {
  class?: string;
  onSelect: () => void;
  accessibilityLabel: string;
  testID?: string;
  children: JSX.Element;
};

export type SessionReadShortcutProps = {
  modifier?: string;
};

export type SessionReadMenuItemProps = {
  sessionId: string;
  Item: (props: ItemProps) => JSX.Element;
  className?: string;
  iconClassName?: string;
  showShortcut?: boolean;
  available?: boolean;
  unread?: boolean;
  toggleSessionRead?: (sessionId: string, unread: boolean) => void;
  modifier?: string;
  testID?: string;
};

const defaultModifier = platform.os === "macos" ? "⌥" : "Alt";

function shortcutLabel(modifier = defaultModifier) {
  return t("sessions.sidebar.session.menu.markUnreadShortcut", { modifier });
}

export function SessionReadMenuItem(props: SessionReadMenuItemProps) {
  const Item = props.Item;
  const label = () => props.unread
    ? t("sessions.sidebar.session.menu.markRead")
    : t("sessions.sidebar.session.menu.markUnread");
  const hint = () => props.unread
    ? t("sessions.sidebar.session.menuHint.markRead")
    : t("sessions.sidebar.session.menuHint.markUnread");

  return () => props.available ? (
    <SessionMenuItemHint hint={hint()}>
      <Item
        testID={props.testID}
        class={props.className}
        onSelect={() => {
          if (props.available) props.toggleSessionRead?.(props.sessionId, props.unread ?? false);
        }}
        accessibilityLabel={label()}
      >
        <Icon
          name={props.unread ? "chat-check" : "checkbox-circle"}
          class={`text-muted-foreground ${props.iconClassName ?? "me-1 size-4"}`}
        />
        <Text class="shrink text-start">{label()}</Text>
        {props.showShortcut === false ? null : <SessionReadShortcut modifier={props.modifier} />}
      </Item>
    </SessionMenuItemHint>
  ) : null;
}

export function SessionReadShortcut(props: SessionReadShortcutProps) {
  return (
    <Text class="ms-auto ps-3 text-[12.5px] leading-[18px] text-muted-foreground">
      {shortcutLabel(props.modifier)}
    </Text>
  );
}
