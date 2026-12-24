import { cleanup, host, mount, Scroll, signal, Text, View } from "nsh";

import { useListScrollMemory } from "../../../src/ported/hooks/useListScrollMemory";
import { useHook } from "../../../src/state/hooks/use-hook";

function ListScrollMemoryApp() {
  const key = signal<string | null>("a");
  const ready = signal(true);
  const visible = signal(true);
  const offset = signal(0);
  const memory = new Map<string, number>();
  const useExternalMemory = host.params.externalMemory === "true";

  function Preview() {
    return <Scroll testID="preview" class="h-40"><View class="h-[1400px]" /></Scroll>;
  }

  function List() {
    const binding = useHook(() => useListScrollMemory(key(), { ready: ready(), memory: useExternalMemory ? memory : undefined }));
    cleanup(() => offset.set(0));
    return (
      <Scroll
        testID="list"
        class="h-40"
        ref={(node) => binding().ref(node)}
        onScroll={(event) => {
          offset.set(Math.round(event.offset.y));
          binding().onScroll(event);
        }}
      >
        <View class="h-[1400px]" />
      </Scroll>
    );
  }

  const actions = [
    { id: "a", press: () => key.set("a") },
    { id: "b", press: () => key.set("b") },
    { id: "pending-b", press: () => { ready.set(false); key.set("b"); } },
    { id: "readiness", press: () => ready.set(!ready()) },
    { id: "same-scroller-preview", press: () => key.set(null) },
    { id: "toggle-preview", press: () => visible.set(!visible()) },
  ];
  return (
    <View>
      <Text>{`offset:${offset()}`}</Text>
      {actions.map(({ id, press }) => <View testID={id} role="button" onPress={press}><Text>{id}</Text></View>)}
      {() => visible() ? <List /> : <Preview />}
    </View>
  );
}

mount(ListScrollMemoryApp);
