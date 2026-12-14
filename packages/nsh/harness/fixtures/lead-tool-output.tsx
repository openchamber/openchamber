import { Text, View } from "nsh";

import { LeadToolOutput } from "../../src/ui/lead-tool-output";
import { leadToolOutputStates } from "../../src/ui/lead-tool-output.states";

export function LeadToolOutputFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {leadToolOutputStates.map(({ id, width, direction, envelope, input, isMobile }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="min-w-0 gap-1.5">
            <LeadToolOutput
              testID={id}
              envelope={envelope}
              input={input}
              directory="/work/openchamber"
              isMobile={isMobile}
              rawToggle={<Text testID={`${id}-raw`} class="text-[12.5px] leading-[18px] text-muted-foreground">Raw</Text>}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
