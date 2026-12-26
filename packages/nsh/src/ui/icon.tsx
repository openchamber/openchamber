import { Image } from "nsh";

import { useButtonIcon } from "./button-icon-slot";
import { DIRECTIONAL_ICONS } from "@/components/icon/directionalIcons";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { givenProps } from "./given-props";

export type { IconName };

export type IconProps = {
  name: IconName;
  class?: string;
  testID?: string;
  accessibilityElementsHidden?: boolean;
};

export function Icon(props: IconProps) {
  useButtonIcon();
  const given = givenProps({
    get testID() { return props.testID; },
    get accessibilityElementsHidden() { return props.accessibilityElementsHidden; },
    get src() { return icons[props.name]; },
    get class() { return `shrink-0 size-4 tint-current${DIRECTIONAL_ICONS.has(props.name) ? " rtl:-scale-x-100" : ""} ${props.class ?? ""}`; },
  });
  return <Image {...given} />;
}
