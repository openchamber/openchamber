import { Text, View } from "nsh";

import { ComposerFloatingPanel } from "../../src/ui/composer-floating-panel";
import { COMPOSER_FLOATING_FRAME_HEIGHT, composerFloatingPanelStates } from "../../src/ui/composer-floating-panel.states";
import { probe } from "../probe";

export function ComposerFloatingPanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {composerFloatingPanelStates.map((state) => (
        <View testID={`${state.id}-frame`} class="justify-end" style={{ width: state.width, height: COMPOSER_FLOATING_FRAME_HEIGHT, direction: state.direction }}>
          <View testID={`${state.id}-anchor`} class="relative h-10 w-full">
            <ComposerFloatingPanel
              testID={state.id}
              header={<Text class="text-[13.5px] leading-[20px] font-medium">{state.title}</Text>}
              compact={state.compact}
              role={state.role}
              ariaLabel={state.title}
              maxHeight={state.maxHeight}
              onClearanceChange={(clearance) => probe(`clearance:${state.id}:${clearance ? clearance.clearance : "none"}`)()}
            >
              {state.rows.length ? (
                <View class="flex-col px-1.5 pb-1.5">
                  {state.rows.map((row, index) => (
                    <View testID={`${state.id}-row-${index}`} class="rounded-md px-1.5 py-1">
                      <Text class="text-[13.5px] leading-[20px]">{row}</Text>
                    </View>
                  ))}
                </View>
              ) : undefined}
            </ComposerFloatingPanel>
          </View>
        </View>
      ))}
    </View>
  );
}
