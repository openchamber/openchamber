import { Text } from "nsh";

import type { ContextPanelMode } from "@/lib/surfaces/modes";
import { zoneOfMode } from "@/lib/workspace/zones";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { ContextMenuItem } from "./context-menu";
import { Icon } from "./icon";

export type ZoneMoveMenuItemsProps = {
  mode: ContextPanelMode;
  isContextWindow?: boolean;
  testID?: string;
};

const ZONE_MOVES = [
  { zone: "left", icon: "layout-left", labelKey: "contextPanel.zone.moveLeft" },
  { zone: "bottom", icon: "layout-bottom", labelKey: "contextPanel.zone.moveBottom" },
  { zone: "right", icon: "layout-right", labelKey: "contextPanel.zone.moveRight" },
] as const;

export function ZoneMoveMenuItems(props: ZoneMoveMenuItemsProps) {
  const current = select(useUIStore, (state) => zoneOfMode(state.contextSurfaceZones, props.mode));
  return (
    <Each of={ZONE_MOVES.filter(({ zone }) => zone !== current())} key={(move) => move.zone}>
      {(move) => {
        const { zone, icon, labelKey } = move();
        const center = () => zone === "bottom" && props.isContextWindow;
        const label = () => t(center() ? "contextPanel.zone.moveCenter" : labelKey);
        return (
          <ContextMenuItem
            testID={props.testID ? `${props.testID}-${zone}` : undefined}
            accessibilityLabel={label()}
            onSelect={() => useUIStore.getState().moveContextSurfaceToZone(props.mode, zone)}
          >
            <Icon
              name={center() ? "layout-center" : icon}
              class={`me-2 size-4 text-muted-foreground${zone === "bottom" ? "" : " rtl:-scale-x-100"}`}
            />
            <Text class="shrink">{label()}</Text>
          </ContextMenuItem>
        );
      }}
    </Each>
  );
}
