import { signal, View } from "nsh";

import { StarterPickerList } from "../../src/ui/draft-starter-picker-list";
import { draftStarterPickerListStates, fixtureMoveTarget } from "../../src/ui/draft-starter-picker-list.states";
import { probe } from "../probe";

export function StarterPickerListFixture() {
  return (
    <View testID="fixture" class="self-start w-[540px] flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground antialiased">
      {draftStarterPickerListStates.map(({ id, width, height, direction, pinnable, overflow }) => {
        const starters = signal(overflow);
        return (
          <View testID={`${id}-frame`} style={{ width, height, direction }}>
            <StarterPickerList
              testID={id}
              pinnable={pinnable}
              overflow={starters()}
              onPick={item => probe(`${id}:pick:${item.type}:${item.name}`)()}
              actions={{
                onRun: starter => probe(`${id}:run:${starter.id}`)(),
                onRemove: starter => probe(`${id}:remove:${starter.id}`)(),
                onToggleShared: starter => {
                  probe(`${id}:${starter.shared ? "personal" : "share"}:${starter.id}`)();
                  starters.set(starters().map(row => row.id === starter.id ? { ...row, shared: !row.shared } : row));
                },
                moveToFrontTarget: fixtureMoveTarget,
                onMoveToFront: (starter, target) => probe(`${id}:front:${starter.id}:${target}`)(),
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
