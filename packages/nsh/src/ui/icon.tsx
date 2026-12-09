import { Image } from "nsh";

import { icons } from "./icons";
import type { IconName } from "./icons";

export type { IconName };

export type IconProps = {
  name: IconName;
  class?: string;
};

export function Icon(props: IconProps) {
  return <Image src={icons[props.name]} class={`shrink-0 size-4 tint-current ${props.class ?? ""}`} />;
}
