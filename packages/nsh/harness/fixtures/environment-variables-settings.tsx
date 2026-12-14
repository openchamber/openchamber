import { View } from "nsh";

import { EnvironmentVariablesSettings } from "../../src/ui/environment-variables-settings";
import { ENVIRONMENT_SETTINGS_ID, environmentSettingsSnapshot } from "../../src/ui/environment-variables-settings.states";
import { probe } from "../probe";

export function EnvironmentVariablesSettingsFixture() {
  let current = { ...environmentSettingsSnapshot };
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground antialiased" style={{ width: 640 }}>
      <EnvironmentVariablesSettings
        testID={ENVIRONMENT_SETTINGS_ID}
        fetchEnvironment={async () => current}
        updateEnvironment={async (update) => {
          probe(`update:${Object.keys(update.variables ?? update.secrets ?? {}).join(",")}`)();
          const names = new Set(current.names);
          for (const [name, value] of Object.entries(update.variables ?? {})) {
            if (value === null) names.delete(name);
            else names.add(name);
          }
          const secrets = current.secrets.filter((name) => !(update.secrets && name in update.secrets));
          current = { names: [...names], secrets };
          return current;
        }}
        restartOpenCode={async () => {
          probe("restart")();
          return true;
        }}
      />
    </View>
  );
}
