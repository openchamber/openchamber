import { Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { OpenChamberToolOutput } from "../../src/ui/open-chamber-tool-output";
import { OPEN_CHAMBER_DIRECTORY, openChamberToolOutputStates, openChamberToolPart } from "../../src/ui/open-chamber-tool-output.states";
import { probe } from "../probe";

export function OpenChamberToolOutputFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {openChamberToolOutputStates.map(({ id, width, direction, envelope, input }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="w-full flex-col gap-2">
            <OpenChamberToolOutput
              envelope={envelope}
              part={openChamberToolPart}
              input={input}
              directory={OPEN_CHAMBER_DIRECTORY}
              isMobile={false}
              openSession={(sessionId, directory) => probe(`${id}:open-session:${sessionId}:${directory}`)()}
              rawToggle={
                <View testID={`${id}-raw`} role="button" onPress={probe(`${id}:raw`)}>
                  <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.toolPart.openchamber.raw.show")}</Text>
                </View>
              }
            />
          </View>
        </View>
      ))}
    </View>
  );
}
