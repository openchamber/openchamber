import { View } from "nsh";

import { SyncKinds } from "../../src/ui/sync-kinds";
import { syncKindsStates } from "../../src/ui/sync-kinds.states";
import { probe } from "../probe";

export function SyncKindsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {syncKindsStates.map((state) => (
        <View testID={`${state.id}-frame`} class="@container" style={{ width: state.width, direction: state.direction }}>
          <SyncKinds
            testID={state.id}
            sync={state.sync}
            busy={state.busy}
            actions={{
              onToggle: (kind, enabled) => probe(`${state.id}:toggle:${kind}:${enabled}`)(),
              onConfirmDeletes: (kind, token) => probe(`${state.id}:confirm:${kind}:${token}`)(),
              onRetire: (kind, retired) => probe(`${state.id}:retire:${kind}:${retired}`)(),
              onResolve: (kind, key) => probe(`${state.id}:resolve:${kind}:${key}`)(),
            }}
          />
        </View>
      ))}
    </View>
  );
}
