import { host, platform, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { SessionWarmingCheckbox } from "../../src/ui/session-warming-checkbox";
import { sessionWarmingCheckboxLocale, sessionWarmingCheckboxStates } from "../../src/ui/session-warming-checkbox.states";
import { probe } from "../probe";

export function SessionWarmingCheckboxFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(sessionWarmingCheckboxLocale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionWarmingCheckboxStates.map(({ id, width, direction, read, rejectSave }) => {
        let writes = 0;
        const saveWarming = async (enabled: boolean) => {
          probe(`${id}:save:${enabled}`)();
          writes += 1;
          if (rejectSave) {
            if (host.params.delayFirstSave) {
              if (writes !== 1) return;
              await new Promise<void>((resolve) => setTimeout(resolve, 1000));
            }
            throw new Error("Session warming write rejected by fixture");
          }
        };
        const initialWarming = read === "pending" || read === "error" ? null : read === "on";
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <SessionWarmingCheckbox testID={id} initialWarming={initialWarming} saveWarming={saveWarming} />
          </View>
        );
      })}
    </View>
  );
}
