import { View } from "nsh";

import { CompactionSettings } from "../../src/ui/compaction-settings";
import { COMPACTION_SETTINGS_OPENCODE_VERSION, compactionSettingsConfig, compactionSettingsStates } from "../../src/ui/compaction-settings.states";
import { probe } from "../probe";

export function CompactionSettingsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {compactionSettingsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <CompactionSettings
            testID={id}
            loadConfig={() => Promise.resolve(compactionSettingsConfig)}
            fetchOpenCodeVersion={() => Promise.resolve(COMPACTION_SETTINGS_OPENCODE_VERSION)}
            writeCompaction={(change) => {
              probe(`write:${id}:${JSON.stringify(change)}`)();
              return Promise.resolve({ ok: true, status: 200 });
            }}
          />
        </View>
      ))}
    </View>
  );
}
