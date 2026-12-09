import { mount, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Native } from "openchamber-native";

import { direction, initializeLocale } from "./src/lib/i18n";

void initializeLocale();

function Shell() {
  return (
    <View style={{ direction: direction() }} class="flex-1 items-center justify-center gap-2 bg-background">
      <Text class="text-foreground">OpenChamber</Text>
      <Text testID="native-version" class="text-foreground">{`native ${Native.version()}`}</Text>
    </View>
  );
}

mount(() => (
  <Window id="main" title="OpenChamber">
    {Shell}
  </Window>
));
