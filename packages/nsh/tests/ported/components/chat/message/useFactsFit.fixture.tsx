import { mount, signal, Text, View } from "nsh";

import { useFactsFit } from "../../../../../src/ported/components/chat/message/useFactsFit";
import type { FactsFitTarget } from "../../../../../src/ported/components/chat/message/useFactsFit";
import { useHook } from "../../../../../src/state/hooks/use-hook";

function FactsFitFixture() {
  const mounted = signal(false);
  const duration = signal("3s");
  const reads = signal(0);
  const subscriptions = signal(0);
  const hidden = signal<ReadonlySet<string>>(new Set());
  let width = 145;
  let modelWidth = 100;
  let refit: (() => void) | undefined;
  const target: FactsFitTarget = {
    contentKey: duration,
    readMeasurements: () => {
      reads.update((count) => count + 1);
      return {
        availableWidth: width,
        modelWidth,
        facts: [{ id: "agent", priority: 1, width: 38 }, { id: "duration", priority: 0, width: 20 }],
      };
    },
    setHidden: hidden.set,
    subscribeLayout: (callback) => {
      subscriptions.update((count) => count + 1);
      refit = callback;
      return () => { subscriptions.update((count) => count - 1); };
    },
  };
  const tick = signal(0);
  useHook(() => {
    void tick();
    useFactsFit({ current: mounted() ? target : null });
  });
  return (
    <View>
      <View role="button" testID="mount" onPress={() => mounted.set(true)}><Text>Mount</Text></View>
      <View role="button" testID="unmount" onPress={() => mounted.set(false)}><Text>Unmount</Text></View>
      <View role="button" testID="tick" onPress={() => tick.update((value) => value + 1)}><Text>Refresh</Text></View>
      <View role="button" testID="text" onPress={() => duration.set("4s")}><Text>Update text</Text></View>
      <View role="button" testID="layout" onPress={() => { width = 180; refit?.(); }}><Text>Widen the footer</Text></View>
      <View role="button" testID="font" onPress={() => { modelWidth = 150; refit?.(); }}><Text>Wider font</Text></View>
      <Text>{`reads:${reads()} subscriptions:${subscriptions()} hidden:${[...hidden()].join(",")}`}</Text>
    </View>
  );
}

mount(FactsFitFixture);
