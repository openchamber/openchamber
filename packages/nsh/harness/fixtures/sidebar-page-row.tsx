import { View } from "nsh";

import { SidebarPageRow } from "../../src/ui/sidebar-page-row";
import { SIDEBAR_PAGE_SHORTCUT_LABEL, sidebarPageRowStates } from "../../src/ui/sidebar-page-row.states";
import { probe } from "../probe";

export function SidebarPageRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sidebarPageRowStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, direction: state.direction }}>
          <SidebarPageRow
            testID={state.id}
            shortcutLabel={SIDEBAR_PAGE_SHORTCUT_LABEL}
            page={{ id: state.id, label: state.label, icon: state.icon, iconSrc: null, open: state.open, toggle: probe(`${state.id}-toggle`), shortcut: state.shortcut }}
          />
        </View>
      ))}
    </View>
  );
}
