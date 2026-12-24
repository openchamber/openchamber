import { Text } from "nsh";
import type { JSX } from "nsh";

import { Tooltip } from "./tooltip";

export function AgentDescriptionTooltip(props: { description?: string; children?: JSX.Element }) {
  return (
    <Tooltip
      delay={450}
      side="right"
      sideOffset={8}
      disabled={!props.description}
      hold={Boolean(props.description)}
      class="transition-none"
      content={<Text class="max-w-xs text-start text-[12.5px] leading-[18px] text-muted-foreground">{props.description ?? ""}</Text>}
    >
      {props.children}
    </Tooltip>
  );
}
