import { signal, View } from "nsh";

import { ReferencePickerRow } from "../../src/ui/reference-picker-row";
import { REFERENCE_NOW, referencePickerRowStates, TRACKER_DESCRIPTOR } from "../../src/ui/reference-picker-row.states";
import type { ReferencePickerRowState } from "../../src/ui/reference-picker-row.states";
import { probe } from "../probe";

function StateRow(props: { state: ReferencePickerRowState }) {
  const { state } = props;
  const checked = signal(state.checked);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <ReferencePickerRow
        testID={state.id}
        item={state.item}
        pullStatus={state.pullStatus}
        highlighted={state.highlighted}
        checked={checked()}
        diffIncluded={state.diffIncluded}
        showRepository={state.showRepository}
        now={REFERENCE_NOW}
        trackerDescriptor={state.item.source === "tracker" ? TRACKER_DESCRIPTOR : undefined}
        onHighlight={probe(`highlight:${state.id}`)}
        onActivate={probe(`activate:${state.id}`)}
        onToggle={() => {
          probe(`toggle:${state.id}`)();
          const current = checked();
          if (current !== null) checked.set(!current);
        }}
      />
    </View>
  );
}

export function ReferencePickerRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {referencePickerRowStates.map((state) => <StateRow state={state} />)}
    </View>
  );
}
