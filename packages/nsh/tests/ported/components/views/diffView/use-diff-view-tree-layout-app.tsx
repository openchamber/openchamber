import { Storage, Text, View, host, mount } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { useDiffViewTreeLayout } from "../../../../../src/ported/components/views/diffView/useDiffViewTreeLayout";
import { useHook } from "../../../../../src/state/hooks/use-hook";

import { TREE_LAYOUT_KEY } from "./use-diff-view-tree-layout-keys";

useUIStore.setState({ diffFileTreeWidth: Number(host.params.stored ?? 240) });
useUIStore.subscribe((next, previous) => {
  if (next.diffFileTreeWidth !== previous.diffFileTreeWidth) {
    void Storage.setItem(TREE_LAYOUT_KEY, JSON.stringify(next.diffFileTreeWidth));
  }
});

const rtl = host.params.direction === "rtl";

function Layout() {
  const layout = useHook(() => useDiffViewTreeLayout(rtl ? "rtl" : "ltr"));
  const label = () => `${layout().fileTreeWidth}|${layout().draggingFileTree ? "dragging" : "idle"}`;
  return (
    <View testID="layout" class="h-40 w-[800px] flex-row" style={{ direction: rtl ? "rtl" : "ltr" }} onLayout={(event) => layout().onFileTreeLayout(event)}>
      <View testID="tree" style={{ width: layout().fileTreeWidth }}>
        <Text testID="state" accessibilityLabel={label()}>{label()}</Text>
      </View>
      <View
        testID="grip"
        role="adjustable"
        accessibilityLabel="Resize"
        class="h-full w-2"
        onKeyDown={(event) => layout().handleFileTreeResizeKey(event)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(event) => layout().handleFileTreeResizeStart(event)}
        onResponderMove={(event) => layout().handleFileTreeResizeMove(event)}
        onResponderRelease={() => layout().handleFileTreeResizeEnd()}
        onResponderTerminate={() => layout().handleFileTreeResizeEnd()}
      />
    </View>
  );
}

mount(() => <Layout />);
