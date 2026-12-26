import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { Data } from "openchamber-native";

import { useConfigStore } from "@/stores/useConfigStore";

import { status } from "../../src/sources/desktop-data";
import { select } from "../../src/state/bind";
import { followNativeConnection } from "../../src/state/connection-bridge";

const answered = signal(0);

function App() {
  followNativeConnection();
  const connected = select(useConfigStore, (state) => state.isConnected);
  const lateAnswer = () => {
    useConfigStore.setState({ isConnected: true, hasEverConnected: true, connectionPhase: "connected" });
    answered.update((count) => count + 1);
  };
  return (
    <View class="flex-1">
      <Text testID="state">{() => `${status().state} connected=${connected()} answers=${answered()}`}</Text>
      <View testID="late-answer" role="button" onPress={lateAnswer} class="h-6 w-32"><Text>late answer</Text></View>
    </View>
  );
}

Data.connect("http://127.0.0.1:9", null, "token");
mount(App);
