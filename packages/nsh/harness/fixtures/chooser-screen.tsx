import { host, View } from "nsh";

import { ChooserScreen } from "../../src/ui/chooser-screen";
import { chooserScreenStates } from "../../src/ui/chooser-screen.states";
import { probe } from "../probe";

export const CHOOSER_AVAILABLE_STATE = "chooser-narrow";

export function ChooserScreenFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {chooserScreenStates.map(({ id, width, height, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <ChooserScreen
            testID={id}
            {...props}
            checkCliAvailability={() => {
              probe(`${id}:check`)();
              return Promise.resolve(id === CHOOSER_AVAILABLE_STATE);
            }}
            pinnedBinary={host.params.pinned === "true" ? "/opt/company/bin/opencode" : null}
            requestFileAccess={() => {
              probe(`${id}:browse`)();
              return Promise.resolve({ success: true, path: " /opt/picked/opencode " });
            }}
            desktopHostsGet={() => Promise.resolve({ hosts: [], defaultHostId: null, initialHostChoiceCompleted: false })}
            desktopHostsSet={(config) => {
              probe(`${id}:hosts:${config.defaultHostId ?? "none"}:${config.initialHostChoiceCompleted === true}`)();
              return Promise.resolve();
            }}
            restartDesktopApp={() => {
              probe(`${id}:restart`)();
              return Promise.resolve(true);
            }}
            reloadConfig={() => {
              probe(`${id}:reload`)();
              return Promise.resolve();
            }}
            onCliAvailable={probe(`${id}:available`)}
          />
        </View>
      ))}
    </View>
  );
}
