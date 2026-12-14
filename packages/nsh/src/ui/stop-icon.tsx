import { Image } from "nsh";

import icon from "./svg/stop-icon.svg";

export type StopIconProps = {
  class?: string;
  testID?: string;
};

export function StopIcon(props: StopIconProps) {
  return () => <Image testID={props.testID} src={icon} accessibilityElementsHidden class={`size-4 tint-current ${props.class ?? ""}`} />;
}
