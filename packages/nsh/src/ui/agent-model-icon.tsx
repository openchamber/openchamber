import { Image, token } from "nsh";

import { icons } from "./icons";

export type AgentModelIconProps = {
  agentName: string | undefined;
  agentColor?: string;
  testID?: string;
};

export function AgentModelIcon(props: AgentModelIconProps) {
  return (
    <Image
      testID={props.testID}
      src={icons["brain-ai-3"]}
      accessibilityElementsHidden
      class="size-[0.8125rem] shrink-0"
      style={{ tintColor: props.agentColor ?? token("status-success") }}
    />
  );
}
