import { mount, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Data, Native } from "openchamber-native";

import { direction, initializeLocale } from "./src/lib/i18n";
import { DataScreen } from "./src/session/session-screen";

Data.connect();
void initializeLocale();

function Shell() {
  return (
    <View style={{ direction: direction() }} class="flex-1 bg-background">
      <View class="flex-row items-center gap-2 border-b border-border px-3 py-2">
        <Text class="text-foreground">OpenChamber</Text>
        <Text testID="native-version" class="text-xs text-foreground opacity-60">{`native ${Native.version()}`}</Text>
      </View>
      <DataScreen />
    </View>
  );
}

mount(() => (
  <Window id="main" title="OpenChamber">
    {Shell}
  </Window>
));
