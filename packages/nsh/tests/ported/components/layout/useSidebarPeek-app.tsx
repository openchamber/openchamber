import { host, mount, signal, Text, View } from "nsh";

import { useSidebarPeek } from "../../../../src/ported/components/layout/useSidebarPeek";
import { useHook } from "../../../../src/state/hooks/use-hook";

type PeekHost = Parameters<typeof useSidebarPeek>[0]["host"];
type PeekEvent = Parameters<Parameters<PeekHost["subscribe"]>[0]>[0];

function Fixture() {
  const enabled = signal(host.params.enabled === "true");
  const listeners = new Set<(event: PeekEvent) => void>();
  const adapter: PeekHost = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    isHeldOpen: () => false,
  };
  const peek = useHook(() => useSidebarPeek({ enabled: enabled(), layoutAnimationMs: 0, host: adapter }));
  const edge = () => listeners.forEach((listener) => listener({
    type: "move", pointer: "mouse", buttons: 0, fromStart: 4, belowHeader: true,
  }));
  return (
    <View>
      <Text>{peek().state || "Closed"}</Text>
      <View testID="edge" role="button" onPress={edge}><Text>Reach edge</Text></View>
      <View testID="enable" role="button" onPress={() => enabled.set(true)}><Text>Enable</Text></View>
      <View testID="disable" role="button" onPress={() => enabled.set(false)}><Text>Disable</Text></View>
    </View>
  );
}

mount(Fixture);
