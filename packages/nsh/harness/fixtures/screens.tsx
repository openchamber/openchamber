import { View } from "nsh";

import { ChatScreen } from "../../src/screens/app-shell";
import { SettingsScreen } from "../../src/screens/settings";

export function ChatFixture() {
  return (
    <View testID="fixture">
      <ChatScreen />
    </View>
  );
}

export function SettingsFixture() {
  return (
    <View testID="fixture">
      <SettingsScreen />
    </View>
  );
}
