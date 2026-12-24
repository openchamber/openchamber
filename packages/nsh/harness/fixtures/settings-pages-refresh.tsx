import { keymap, signal, Text, View } from "nsh";

import { OpenChamberPage } from "../../src/ui/open-chamber-page";
import type { OpenChamberChildSettings } from "../../src/ui/open-chamber-page";
import { recordProbe } from "../probe";

export function SettingsPagesRefreshFixture() {
  const revision = signal(0);
  keymap.bind("f9", () => revision.update((value) => value + 1), { when: "always", overFocused: true });
  const general = (): OpenChamberChildSettings => ({
    tools: { loadGuestCatalog: async () => { await recordProbe("tools built"); } },
    environment: {
      enterpriseMode: revision() > 0,
      fetchEnvironment: async () => {
        await recordProbe("environment built");
        return {};
      },
    },
  });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Text testID="revision">{`Read ${revision()}`}</Text>
      <View style={{ width: 640, height: 2400 }}>
        <OpenChamberPage testID="general" section="general" childSettings={general()} />
      </View>
    </View>
  );
}
