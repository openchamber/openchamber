import { Image } from "nsh";

import icon from "./svg/fusion-icon.svg";

export type FusionIconProps = {
  class?: string;
  testID?: string;
};

export function FusionIcon(props: FusionIconProps) {
  return () => <Image testID={props.testID} src={icon} accessibilityElementsHidden class={`size-4 tint-current ${props.class ?? ""}`} />;
}
