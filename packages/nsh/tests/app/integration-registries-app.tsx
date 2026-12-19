import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";

import { refreshIntegrationRegistries } from "../../src/app/settings-pages/integration-registries";
import { Button } from "../../src/ui/button";

function App() {
  const connection = signal<string | null>(null);
  const reads = signal(0);
  useSourceControlAuthStore.setState({ refreshAll: async () => { reads.update((count) => count + 1); } });
  // SAFETY: the registries read only `providers` here; the account read is replaced above.
  registerRuntimeAPIs({ sourceControl: { providers: async () => [] } } as never);
  refreshIntegrationRegistries(connection);
  return (
    <View class="flex-1">
      <Button testID="connect" label="Connect" onPress={() => connection.set("server")} />
      <Button testID="drop" label="Drop" onPress={() => connection.set(null)} />
      <Text>{`reads ${reads()}`}</Text>
    </View>
  );
}

mount(App);
