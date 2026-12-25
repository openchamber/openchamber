import { Text, View } from "nsh";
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
    if (!place) return null;
    return (
      <View class="max-w-[35%] shrink-0 flex-row">
        <Text
          testID={props.testID}
          class="min-w-0 max-w-[192px] shrink truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
          tooltip={<TooltipContent><Text>{place}</Text></TooltipContent>}
        >
          {place}
        </Text>
      </View>
    );
  };
}
