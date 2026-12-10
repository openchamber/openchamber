import { Image } from "nsh";

import { icons } from "./icons";
import type { IconName } from "./icons";

export type { IconName };

export type IconProps = {
  name: IconName;
  class?: string;
  testID?: string;
};

export function Icon(props: IconProps) {
  return <Image testID={props.testID} src={icons[props.name]} class={`shrink-0 size-4 tint-current ${props.class ?? ""}`} />;
}
