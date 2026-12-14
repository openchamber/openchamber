import { Image, token } from "nsh";

import { LEAD_BOT_ICONS, LEAD_COLOR_KEYS } from "@/lib/leadAvatar";
import type { LeadAvatar } from "@/lib/leadAvatar";

import { icons } from "./icons";

export type LeadAvatarIconProps = {
  sessionId: string;
  avatar: LeadAvatar;
  shownLeadAvatar?: LeadAvatar;
  className?: string;
  class?: string;
  role?: "img";
  "aria-hidden"?: boolean | "true" | "false";
  "aria-label"?: string;
  testID?: string;
};

export function LeadAvatarIcon(props: LeadAvatarIconProps) {
  const avatar = () => props.shownLeadAvatar ?? props.avatar;
  const tint = () => {
    const value = avatar().color;
    if (!value) return undefined;
    const syntax = LEAD_COLOR_KEYS.find((key) => key === value);
    return { tintColor: syntax ? token(`syntax-${syntax}`) : value };
  };
  const hidden = () => props["aria-hidden"] !== false && props["aria-hidden"] !== "false";

  return (
    <Image
      testID={props.testID}
      src={icons[LEAD_BOT_ICONS[avatar().icon]]}
      class={`object-contain ${props.className ?? ""} ${props.class ?? ""} ${avatar().color ? "" : "tint-current text-muted-foreground"}`}
      style={tint()}
      accessibilityElementsHidden={hidden()}
      role={props.role === "img" ? "image" : undefined}
      accessibilityLabel={props["aria-label"]}
    />
  );
}
