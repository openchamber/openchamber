import { host, mount, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { flushDeferredStorage } from "@/stores/utils/safeStorage";

import { showLocale } from "../../../../src/lib/i18n";
import { useVSCodeSidebarResize } from "../../../../src/ported/components/layout/useVSCodeSidebarResize";
import { select } from "../../../../src/state/bind";
import { useHook } from "../../../../src/state/hooks/use-hook";

const start = { identifier: 1, pageX: 0 };

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

function App() {
  useUIStore.setState({ sidebarWidth: 300 });
  const shown = signal(true);
  const reloaded = signal(false);
  const ready = signal(host.params.rtl !== "true");
  if (!ready()) void showLocale("ar").then((loaded) => ready.set(loaded));
  const resize = useHook(() => useVSCodeSidebarResize(shown()));
  const stored = select(useUIStore, (state) => state.sidebarWidth);
  const reload = async () => {
    const storage = useUIStore.persist.getOptions().storage;
    if (!storage) throw new Error("No UI storage");
    flushDeferredStorage();
    const saved = await storage.getItem("ui-store");
    if (!saved) throw new Error("No persisted sidebar width");
    useUIStore.setState(useUIStore.getInitialState(), true);
    await storage.setItem("ui-store", saved);
    flushDeferredStorage();
    await useUIStore.persist.rehydrate();
    reloaded.set(true);
  };
  return (
    <View>
      <Text>{`${ready() ? "ready" : "loading"}:${resize().width}:${stored()}:${resize().isResizing}`}</Text>
      {reloaded() ? <Text>Reloaded from storage</Text> : null}
      {shown() ? <View testID="handle" class="h-10 w-8" ref={(node) => resize().handleRef(node)}
        onStartShouldSetResponder={() => true} onResponderGrant={resize().onPointerDown}
        onResponderMove={resize().onPointerMove} onResponderRelease={resize().onPointerEnd}
        onResponderTerminate={resize().onPointerEnd} /> : null}
      <Button id="start" onPress={() => resize().onPointerDown(start)} />
      <Button id="wide" onPress={() => resize().onPointerMove({ ...start, pageX: 400 })} />
      <Button id="plus-60" onPress={() => resize().onPointerMove({ ...start, pageX: 60 })} />
      <Button id="minus-40" onPress={() => resize().onPointerMove({ ...start, pageX: -40 })} />
      <Button id="foreign" onPress={() => resize().onPointerMove({ identifier: 2, pageX: 500 })} />
      <Button id="end" onPress={() => resize().onPointerEnd(start)} />
      <Button id="hide" onPress={() => shown.set(false)} />
      <Button id="show" onPress={() => shown.set(true)} />
      <Button id="reload" onPress={() => void reload()} />
    </View>
  );
}

mount(App);
