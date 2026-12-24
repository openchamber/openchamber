import { host, signal, View } from "nsh";

import { SortableTabsStrip } from "../../src/ui/sortable-tabs-strip";
import { tabStripItems, tabStripStates } from "../../src/ui/sortable-tabs-strip.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

function Strip(props: { state: typeof tabStripStates[number] }) {
  const state = props.state;
  const active = signal("first");
  const items = signal(tabStripItems.map((item) => ({ ...item,
    icon: item.id === "third" ? <Icon name="file-edit" class="size-4" /> : undefined,
  })));
  return (
    <View class="flex-row" style={{ width: state.width, height: state.height }}>
      <SortableTabsStrip
        {...state}
        testID={state.id}
        label="Tabs"
        closeLabel={(label) => `Close ${label}`}
        items={items()}
        activeId={active()}
        onSelect={(id) => {
          probe(`select:${state.id}:${id}`)();
          active.set(id);
        }}
        onClose={(id) => probe(`close:${state.id}:${id}`)()}
        onDoubleClickTab={(id) => probe(`double:${state.id}:${id}`)()}
        onTabContextMenu={(id) => probe(`menu:${state.id}:${id}`)()}
        onTabDragOut={host.params.dragOut ? (id, outside) => {
          if (outside({ x: 0, y: 0 })) probe(`drag-outside:${state.id}:${id}`)();
          return {
            move: () => undefined,
            finish: () => {
              probe(`drag-finish:${state.id}:${id}`)();
              return true;
            },
            cancel: probe(`drag-cancel:${state.id}:${id}`),
          };
        } : undefined}
        onReorder={(from, to) => {
          probe(`reorder:${state.id}:${from}:${to}`)();
          const next = items().slice();
          const index = next.findIndex((item) => item.id === to);
          const [item] = next.splice(next.findIndex((item) => item.id === from), 1);
          next.splice(index, 0, item);
          items.set(next);
        }}
        scrollWithWheel
      />
    </View>
  );
}

export function SortableTabsStripFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 p-4 bg-background text-foreground">
      {tabStripStates.map((state) => <Strip state={state} />)}
    </View>
  );
}
