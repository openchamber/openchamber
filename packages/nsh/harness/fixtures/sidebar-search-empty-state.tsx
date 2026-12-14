import { View } from "nsh";

import { SidebarSearchEmptyState } from "../../src/ui/sidebar-search-empty-state";
import { sidebarSearchEmptyStateStates } from "../../src/ui/sidebar-search-empty-state.states";

export function SidebarSearchEmptyStateFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sidebarSearchEmptyStateStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SidebarSearchEmptyState testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
