import { mount, signal, Text, View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { SortableTabsStrip } from "../../src/ui/sortable-tabs-strip";

const NAMES = ["status", "files", "terminal", "notes"];

function App() {
  const active = signal("status");
  const extra = signal(false);
  const reads = { count: 0 };
  const shown = signal(0);
  const items = () => {
    reads.count += 1;
    return (extra() ? [...NAMES, "pages"] : NAMES).map((id) => ({ id, label: id, icon: <Icon name="terminal" class="size-3.5" /> }));
  };
  return (
    <View class="h-40 w-96">
      <SortableTabsStrip testID="strip" items={items()} activeId={active()} label="Sections" closeLabel={(label) => label}
        onSelect={active.set} onReorder={() => {}} variant="active-pill" layoutMode="scrollable" inactiveTabsIconOnly compactPill />
      <View testID="add" class="h-8 w-8" onPress={() => extra.set(true)} />
      <View testID="count" class="h-8 w-8" onPress={() => shown.set(reads.count)} />
      <Text>{`reads ${shown()}`}</Text>
    </View>
  );
}

mount(App);
