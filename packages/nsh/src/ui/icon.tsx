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
    testID: () => props.testID,
    accessibilityElementsHidden: () => props.accessibilityElementsHidden,
    src: () => icons[props.name],
    class: () => `shrink-0 size-4 tint-current${DIRECTIONAL_ICONS.has(props.name) ? " rtl:-scale-x-100" : ""} ${props.class ?? ""}`,
  });
  return <Image {...given} />;
}
