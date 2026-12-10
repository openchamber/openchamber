import { Text } from "nsh";
import { machinePlaceLabel } from '@/components/chat/machinePlaceLabel';
import type { WorkflowAgent } from '@/lib/workflows/model';
import { translate } from "../lib/i18n";
import { TooltipContent } from "./tooltip";

export type WorkflowAgentPlaceProps = {
  agent: WorkflowAgent;
  testID?: string;
};

export function WorkflowAgentPlace(props: WorkflowAgentPlaceProps) {
  return () => {
    const { agent } = props;
    if (!agent.machine && !agent.sessionId) return null;
    const place = machinePlaceLabel(translate, agent.machine?.name, agent.chosenByAuto);
    return (
      <Text
        testID={props.testID}
        class="max-w-[min(12rem,35%)] shrink-0 truncate text-[12px] leading-[17px] text-muted-foreground"
        tooltip={place ? <TooltipContent><Text>{place}</Text></TooltipContent> : undefined}
      >
        {place}
      </Text>
    );
  };
}
