import { mount, signal, Text, View } from "nsh";

import { StartupScreen } from "../../src/desktop/startup-screen";

const failure = signal("");
const restarts = signal(0);

mount(() => (
  <View class="flex-1">
    <StartupScreen failure={failure()} onRestart={() => restarts.set(restarts() + 1)} />
    <Text testID="fail" onPress={() => failure.set("Could not start OpenChamber.")}>{`restarts ${restarts()}`}</Text>
  </View>
));
