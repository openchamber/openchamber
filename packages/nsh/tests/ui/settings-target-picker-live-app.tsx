import "../../src/host/install";

import { computed, keymap, mount, signal, Text, View } from "nsh";
import type { NodeMark } from "@/lib/locations/nodes-store";

import { SettingsNavGroup } from "../../src/ui/settings-target-picker";

const node = (id: string, name: string, reach: NodeMark["reach"]): NodeMark => ({
  id, name, reach, serverId: null, state: "complete", conflicts: 0, route: "direct", slots: null, projects: [],
});

function LivePickerApp() {
  const swapped = signal(false);
  const target = computed(() => ({
    area: "opencode" as const, machine: null, pending: false, hasMachines: true,
    nodes: [
      node("0123456789ab", "Studio", swapped() ? "unreachable" : "online"),
      node("0123456789ac", "Laptop", swapped() ? "online" : "unreachable"),
    ],
  }));
  keymap.bind("f8", () => { swapped.set(true); }, { when: "always" });
  return (
    <View class="w-72 p-4">
      <SettingsNavGroup group="opencode" first mobile={false} testID="live"
        area={target().area} machine={target().machine} pending={target().pending} hasMachines={target().hasMachines} nodes={target().nodes}>
        <Text testID={swapped() ? "swapped" : "waiting"}>Page</Text>
      </SettingsNavGroup>
    </View>
  );
}

mount(() => <LivePickerApp />);
