import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";

import { followOpenCodeDefaults } from "../../src/app/connection/opencode-defaults";
import { select } from "../../src/state/bind";
import { Button } from "../../src/ui/button";
import { catalogFor } from "./composer-context-catalog";

const CHATS = "/work/chats";
const PROJECT = "/work/app";
const SETTINGS_MODEL = "gone-provider/gone-model";

const reads = signal<string[]>([]);
let away = false;
opencodeClient.getConfig = async (directory) => {
  reads.update((list) => [...list, `${directory}:${away ? "refused" : "answered"}`]);
  if (away) throw new Error("the server is away");
  return { model: "chats-provider/second-model" };
};

const { providers: [provider], agents } = catalogFor("chats");
const [model] = provider.models;
const chats = {
  providers: [{ ...provider, models: [model, { ...model, id: "second-model", modelID: "second-model", name: "second-model" }] }],
  agents, providersLoaded: true, agentsLoaded: true,
  currentProviderId: "gone-provider", currentModelId: "gone-model", currentAgentName: undefined,
  selectedProviderId: "", agentModelSelections: {}, defaultProviders: {},
};
const loadChats = () => useConfigStore.setState((state) => ({ directoryScoped: { ...state.directoryScoped, [CHATS]: chats } }));
const connect = (connected: boolean) => {
  away = !connected;
  useConfigStore.setState({ isConnected: connected });
};

useConfigStore.setState({
  activeDirectoryKey: PROJECT, directoryScoped: {}, isConnected: true,
  settingsDefaultsLoaded: true, settingsDefaultModel: SETTINGS_MODEL,
});

const shown = select(useConfigStore, (state) => {
  const scoped = state.directoryScoped[CHATS];
  return scoped ? `${scoped.currentProviderId}/${scoped.currentModelId}` : "none";
});

function Screen() {
  followOpenCodeDefaults();
  return (
    <View class="flex-1">
      <Button testID="load" label="Load the chats catalog" onPress={loadChats} />
      <Button testID="leave" label="Lose the server" onPress={() => connect(false)} />
      <Button testID="drop" label="Lose the server before the app notices" onPress={() => { away = true; }} />
      <Button testID="return" label="Get the server back" onPress={() => connect(true)} />
      <Text testID="model">{`model ${shown()}`}</Text>
      <Text testID="reads">{`reads ${reads().join(" ")}`}</Text>
    </View>
  );
}

mount(() => <Screen />);
