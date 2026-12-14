import { signal, View } from "nsh";

import { SettingsSortableVisibilityList } from "../../src/ui/settings-sortable-visibility-list";
import {
  SORTABLE_DRAG_INSTRUCTIONS,
  SORTABLE_SETTINGS_PREFIX,
  settingsSortableVisibilityListStates,
} from "../../src/ui/settings-sortable-visibility-list.states";
import type { SettingsSortableVisibilityListState } from "../../src/ui/settings-sortable-visibility-list.states";
import { probe } from "../probe";

function List(props: { state: SettingsSortableVisibilityListState }) {
  const { id } = props.state;
  const items = signal(props.state.items.map((item) => ({ ...item })));
  const dragStarted = probe(`${id}:dragging:true`);
  const dragEnded = probe(`${id}:dragging:false`);
  return (
    <SettingsSortableVisibilityList
      testID={id}
      items={items()}
      settingsItemPrefix={SORTABLE_SETTINGS_PREFIX}
      dragInstructions={SORTABLE_DRAG_INSTRUCTIONS}
      onVisibleChange={(item, visible) => {
        probe(`${id}:visible:${item}:${visible}`)();
        items.set(items().map((entry) => (entry.id === item ? { ...entry, visible } : entry)));
      }}
      onReorder={(ids) => {
        probe(`${id}:reorder:${ids.join(",")}`)();
        items.set(ids.flatMap((next) => items().filter((entry) => entry.id === next)));
      }}
      onDraggingChange={(dragging) => (dragging ? dragStarted() : dragEnded())}
    />
  );
}

export function SettingsSortableVisibilityListFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {settingsSortableVisibilityListStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <List state={state} />
        </View>
      ))}
    </View>
  );
}
