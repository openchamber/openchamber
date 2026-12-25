import { Text, View } from "nsh";

import { sessionTreeRowPaddingLeft } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import { resolveGuestIconName } from "@/lib/guests/icon";

import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { GuestIcon } from "./guest-rail-icon";
import { TooltipContent, TooltipView } from "./tooltip";

export type SidebarPage = {
  id: string;
  label: string;
  icon: string;
  iconSrc: string | null;
  open: boolean;
  toggle: () => void;
  shortcut: string | null;
};

export type SidebarPageRowProps = {
  page: SidebarPage;
  shortcutLabel?: string;
  testID?: string;
};

export function SidebarPageRow(props: SidebarPageRowProps) {
  const shortcut = () => (props.page.shortcut ? props.shortcutLabel ?? "" : "");
  return (
    <TooltipView
      testID={props.testID}
      role="button"
      focusable
      accessibilityLabel={props.page.label}
      accessibilityState={{ pressed: props.page.open }}
      onPress={() => props.page.toggle()}
      tooltip={shortcut() ? (
        <TooltipContent side="top">
          <TooltipLabelWithShortcut label={props.page.label} shortcut={shortcut()} />
        </TooltipContent>
      ) : undefined}
      style={{ paddingStart: Number.parseFloat(sessionTreeRowPaddingLeft(0)) }}
      class={cx(
        "my-px w-full flex-row items-center gap-1.5 rounded-md py-[5px] max-[1025px]:pointer-coarse:min-h-9 pe-2.5 focus-visible:ring-2 focus-visible:ring-ring",
        props.page.open
          ? "bg-oc-selected text-interactive-selection-foreground"
          : "hover:bg-interactive-hover/60",
      )}
    >
      <View class="h-3.5 w-3.5 shrink-0 items-center justify-center text-muted-foreground">
        <GuestIcon icon={resolveGuestIconName(props.page.icon)} iconSrc={props.page.iconSrc ?? undefined} class="size-3.5" />
      </View>
      <Text
        class={cx(
          "min-w-0 flex-1 truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
          props.page.open ? "text-interactive-selection-foreground" : "text-oc-title-rest",
        )}
      >
        {props.page.label}
      </Text>
    </TooltipView>
  );
}
