import { cleanup, host, mount, signal, Text, View } from "nsh";

import { ContextPanel } from "../../src/ui/context-panel";
import { contextPanelStates } from "../../src/ui/context-panel.states";

const [state] = contextPanelStates;
const mounted = signal(0);
const built = signal(0);

function Contents() {
  mounted.update((count) => count + 1);
  built.update((count) => count + 1);
  cleanup(() => mounted.update((count) => count - 1));
  return <Text>Contents</Text>;
}

function App() {
  const open = signal(true);
  const mode = signal<"git" | "notes">("git");
  const visited = signal(0);
  const expandPresses = signal(0);
  cleanup(host.on("visit", () => visited.update((count) => count + 1)));
  cleanup(host.on("toggle", () => open.set(!open())));
  cleanup(host.on("notes", () => mode.set("notes")));
  return (
    <View class="h-full flex-row">
      <Text>{`mounted ${mounted()}`}</Text>
      <Text>{`built ${built()}`}</Text>
      <Text>{`visited ${visited()} expand ${expandPresses()}`}</Text>
      <ContextPanel testID="panel" onToggleExpanded={() => expandPresses.update((count) => count + 1)} open={open()} size={400} activeTab={{ ...state.tabs[0], mode: mode(), touchedAt: visited() }} retainedContent={<Contents />} />
    </View>
  );
}

mount(App);
