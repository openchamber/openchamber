import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import type { DropdownMenuItemProps } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { SessionMenuItemHint } from "./session-menu-item-hint";

export type TrackBlockedByPinItemProps = {
  Item: (props: Pick<DropdownMenuItemProps, "disabled" | "children" | "accessibilityLabel" | "testID">) => JSX.Element;
  touch: boolean;
  testID?: string;
};

export function TrackBlockedByPinItem(props: TrackBlockedByPinItemProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return () => {
    const Item = props.Item;
    const label = t("sessions.sidebar.session.work.track");
    const inlineHint = props.touch ? t("sessions.sidebar.session.menuHint.trackPinnedTouch") : undefined;
    const item = (
      <Item
        disabled
        testID={props.testID}
        accessibilityLabel={inlineHint ? `${label} ${inlineHint}` : label}
      >
        <Icon name="eye" testID={id("icon")} class={`me-1 ${props.touch ? "size-4" : "size-3.5"} text-muted-foreground`} />
        <View class="min-w-0 max-w-64 shrink flex-col text-start">
          <Text testID={id("label")}>{label}</Text>
          {inlineHint === undefined ? null : (
            <Text testID={id("inline-hint")} class="whitespace-normal text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">
              {inlineHint}
            </Text>
          )}
        </View>
      </Item>
    );
    if (props.touch) return item;
    return (
      <SessionMenuItemHint testID={id("hint-trigger")} hint={t("sessions.sidebar.session.menuHint.trackPinned")}>
        {item}
      </SessionMenuItemHint>
    );
  };
}
