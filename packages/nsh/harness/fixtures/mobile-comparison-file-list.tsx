import { host, platform, View } from "nsh";

import { MobileComparisonFileList } from "../../src/ui/mobile-comparison-file-list";
import { mobileComparisonFileListStates } from "../../src/ui/mobile-comparison-file-list.states";
import { probe } from "../probe";

export function MobileComparisonFileListFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {mobileComparisonFileListStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <MobileComparisonFileList
            testID={state.id}
            files={state.files}
            onSelect={(path) => probe(`${state.id}:onSelect:${path}`)()}
            memoryKey={null}
            memoryReady
          />
        </View>
      ))}
    </View>
  );
}
