import { View } from "nsh";

import { SyncAppEffects, SyncRuntimeEffects } from "../../src/ui/app-effects";
import { appEffectsStates } from "../../src/ui/app-effects.states";
import { probe } from "../probe";

export function SyncRuntimeEffectsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {appEffectsStates.map((state) => (
        <View testID={`${state.id}-frame`} class="h-1 w-40">
          {state.kind === "app" ? (
            <SyncAppEffects
              testID={state.id}
              backgroundWorkEnabled={state.backgroundWorkEnabled}
              appEffects={(enabled) => probe(`${state.id}:app:${enabled}`)()}
              runtimeEffects={(enabled) => probe(`${state.id}:runtime:${enabled}`)()}
            />
          ) : (
            <SyncRuntimeEffects
              testID={state.id}
              backgroundWorkEnabled={state.backgroundWorkEnabled}
              runtimeEffects={(enabled) => probe(`${state.id}:runtime:${enabled}`)()}
            />
          )}
        </View>
      ))}
    </View>
  );
}
