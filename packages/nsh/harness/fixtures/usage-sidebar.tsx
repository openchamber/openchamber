import { signal, View } from "nsh";

import { UsageSidebar } from "../../src/ui/usage-sidebar";
import { USAGE_SIDEBAR_SELECTED, usageSidebarStates } from "../../src/ui/usage-sidebar.states";
import { probe } from "../probe";

export function UsageSidebarFixture() {
  const selected = signal<string | null>(USAGE_SIDEBAR_SELECTED);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {usageSidebarStates.map(({ id, width, height, direction }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <UsageSidebar
            testID={id}
            selectedProviderId={selected()}
            onSelectProvider={(providerId) => {
              probe(`${id}:select:${providerId}`)();
              selected.set(providerId);
            }}
            onItemSelect={probe(`${id}:item-select`)}
            onRefresh={probe(`${id}:refresh`)}
          />
        </View>
      ))}
    </View>
  );
}
