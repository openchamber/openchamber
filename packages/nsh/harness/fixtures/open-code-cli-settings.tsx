import { View } from "nsh";

import { OpenCodeCliSettings } from "../../src/ui/open-code-cli-settings";
import { openCodeCliSettingsStates } from "../../src/ui/open-code-cli-settings.states";
import { probe } from "../probe";

export function OpenCodeCliSettingsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {openCodeCliSettingsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <OpenCodeCliSettings
            testID={id}
            pinnedBinary={null}
            connectedToSharedService={() => false}
            isDesktopShell={false}
            reloadOpenCodeConfiguration={() => {
              probe(`reload:${id}`)();
              return Promise.resolve();
            }}
            restartOpenCode={() => {
              probe(`restart:${id}`)();
              return Promise.resolve();
            }}
            sharedServiceRestartCommand="opencode service restart"
          />
        </View>
      ))}
    </View>
  );
}
