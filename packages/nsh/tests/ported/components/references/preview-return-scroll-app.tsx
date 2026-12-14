import { cleanup, host, mount, Scroll, signal, Text, View } from "nsh";
import type { ScrollRef } from "nsh";

import { usePreviewReturnScroll } from "../../../../src/ported/components/references/usePreviewReturnScroll";
import { useHook } from "../../../../src/state/hooks/use-hook";

function Scroller(props: { name: string; preview: string | null; binding: ReturnType<typeof usePreviewReturnScroll> }) {
  let scroller: ScrollRef | null = null;
  return (
    <Scroll
      class="h-32 w-72"
      testID={`scroll-${props.name}`}
      ref={(node) => { scroller = node; props.binding.ref(node); }}
      onScroll={({ offset }) => props.binding.onScroll(scroller, offset.y)}
    >
      <Text testID={`top-${props.name}`}>{props.preview ?? "list"}</Text>
      <View style={{ height: props.preview ? 350 : 2000 }} />
    </Scroll>
  );
}

function App() {
  const preview = signal<string | null>(null);
  const replaced = signal(false);
  const binding = useHook(() => usePreviewReturnScroll(preview()));
  cleanup(host.on("preview", (command) => {
    if (command === "replace") replaced.set(true);
    else if (command === "back") preview.set(null);
    else if (command === "a" || command === "b") preview.set(command);
  }));
  return (
    <View class="flex-1 bg-background p-4">
      {replaced()
        ? <Scroller name="second" preview={preview()} binding={binding()} />
        : <Scroller name="first" preview={preview()} binding={binding()} />}
    </View>
  );
}

mount(App);
