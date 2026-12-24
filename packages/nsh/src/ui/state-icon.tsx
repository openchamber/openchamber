import { Image } from "nsh";

import { DIRECTIONAL_ICONS } from "@/components/icon/directionalIcons";

import { customColor, cx, tokenTextClass } from "./class-names";
import { icons } from "./icons";
import type { IconName } from "./icons";

export function StateIcon(props: { name: IconName; color?: string | null; class?: string; testID?: string }) {
  return (
    <Image
      testID={props.testID}
      src={icons[props.name]}
      accessibilityElementsHidden
      class={cx("shrink-0 tint-current", DIRECTIONAL_ICONS.has(props.name) && "rtl:-scale-x-100", tokenTextClass(props.color), props.class)}
      style={{ tintColor: customColor(props.color) }}
    />
  );
}
