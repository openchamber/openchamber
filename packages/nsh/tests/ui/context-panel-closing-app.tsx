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
  cleanup(host.on("toggle", () => open.set(!open())));
  cleanup(host.on("notes", () => mode.set("notes")));
  return (
    <View class="h-full flex-row">
      <Text>{`mounted ${mounted()}`}</Text>
      <Text>{`built ${built()}`}</Text>
      <ContextPanel testID="panel" open={open()} size={400} activeTab={{ ...state.tabs[0], mode: mode() }} retainedContent={<Contents />} />
    </View>
  );
}

mount(App);
