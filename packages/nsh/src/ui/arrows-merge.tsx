import { Image } from "nsh";

import icon from "./svg/arrows-merge.svg";

export type ArrowsMergeProps = {
  class?: string;
  testID?: string;
};

export function ArrowsMerge(props: ArrowsMergeProps) {
  return () => <Image testID={props.testID} src={icon} accessibilityElementsHidden class={`size-4 tint-current ${props.class ?? ""}`} />;
}
