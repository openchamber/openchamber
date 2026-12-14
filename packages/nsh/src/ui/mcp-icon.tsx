import { Image } from "nsh";

import icon from "./svg/mcp-icon.svg";

export type McpIconProps = {
  class?: string;
  testID?: string;
};

export function McpIcon(props: McpIconProps) {
  return () => <Image testID={props.testID} src={icon} accessibilityElementsHidden class={`size-4 tint-current ${props.class ?? ""}`} />;
}
