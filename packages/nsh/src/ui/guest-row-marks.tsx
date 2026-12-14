import { Image, Text, View } from "nsh";

import { DIRECTIONAL_ICONS } from "@/components/icon/directionalIcons";
import { iconSpriteData } from "@/components/icon/sprite";
import { resolveGuestIconName } from "@/lib/guests/icon";
import type { RowGuestMark } from "@/lib/guests/marks";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { cx } from "./class-names";
import { SidebarRowMarkTooltip } from "./sidebar-row-mark-tooltip";

export type GuestRowMarkIconProps = {
  mark: RowGuestMark;
  className?: string;
  testID?: string;
};

export type GuestRowMarksProps = {
  marks: readonly RowGuestMark[];
  onOpen: (mark: RowGuestMark) => void;
  testID?: string;
};

export type GuestRowMarkLinesProps = {
  marks: readonly RowGuestMark[];
  testID?: string;
};

const MARK_TONE_CLASS = {
  neutral: "text-muted-foreground",
  info: "text-status-info",
  success: "text-status-success",
  warning: "text-status-warning",
  error: "text-status-error",
} satisfies Record<RowGuestMark["tone"], string>;

const ROW_GUEST_MARKS_SHOWN = 2;

function markLabel(mark: RowGuestMark) {
  return t("sessions.sidebar.session.guestMark.label", { name: mark.guestName, text: mark.text });
}

export function GuestRowMarkIcon(props: GuestRowMarkIconProps) {
  const name = () => resolveGuestIconName(props.mark.icon);
  const src = () => `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${iconSpriteData[name()]}</svg>`,
  )}`;
  return (
    <Image
      testID={props.testID}
      src={src()}
      accessibilityElementsHidden
      class={cx("h-3 w-3 shrink-0 tint-current", MARK_TONE_CLASS[props.mark.tone], DIRECTIONAL_ICONS.has(name()) && "rtl:-scale-x-100", props.className)}
    />
  );
}

function GuestRowMark(props: { mark: RowGuestMark; onOpen: GuestRowMarksProps["onOpen"]; testID?: string }) {
  const opens = () => Boolean(props.mark.panel || props.mark.url);
  return (
    <SidebarRowMarkTooltip
      testID={props.testID ? `${props.testID}-tooltip` : undefined}
      label={markLabel(props.mark)}
      onPress={opens() ? () => props.onOpen(props.mark) : undefined}
      renderTrigger={(bindings) => (
        <View
          {...bindings}
          testID={props.testID}
          role={opens() ? "button" : "image"}
          focusable={opens()}
          accessibilityLabel={markLabel(props.mark)}
          class={cx("flex-row shrink-0 items-center", opens() && "rounded-[4px] focus-visible:bg-interactive-hover")}
        >
          <GuestRowMarkIcon mark={props.mark} />
        </View>
      )}
    />
  );
}

export function GuestRowMarks(props: GuestRowMarksProps) {
  return (
    <>
      {props.marks.slice(0, ROW_GUEST_MARKS_SHOWN).map((mark) => (
        <GuestRowMark
          mark={mark}
          onOpen={props.onOpen}
          testID={props.testID ? `${props.testID}-${mark.guestId}` : undefined}
        />
      ))}
    </>
  );
}

export function GuestRowMarkLines(props: GuestRowMarkLinesProps) {
  return (
    <>
      {props.marks.map((mark) => (
        <View
          testID={props.testID ? `${props.testID}-${mark.guestId}` : undefined}
          class="min-w-0 flex-row items-start gap-1.5 text-muted-foreground"
        >
          <GuestRowMarkIcon mark={mark} className="mt-0.5" />
          <Text
            class="min-w-0 shrink break-words"
            style={{ writingDirection: "auto", textAlign: getInlineStartSide(direction()) }}
          >
            {markLabel(mark)}
          </Text>
        </View>
      ))}
    </>
  );
}
