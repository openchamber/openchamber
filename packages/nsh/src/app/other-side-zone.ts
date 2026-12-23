import { isZoneShown, resolveZoneActiveTab, sideZoneWidth, type ContextZone } from "@/lib/workspace/zones";
import type { useUIStore } from "@/stores/useUIStore";

import { WORK_STATUS_COLUMN_WIDTH } from "../ported/components/chat/work-status/useWorkStatusVisibility";
import type { useRightSlotStore } from "../ported/components/layout/rightSlot";

type UIState = ReturnType<typeof useUIStore.getState>;
type RightSlot = ReturnType<typeof useRightSlotStore.getState>;

export function otherSideReserved(zone: ContextZone, panel: UIState["contextPanelByDirectory"][string] | undefined, ui: UIState, slot: RightSlot): number {
  if (zone === "bottom") return 0;
  const other = zone === "left" ? "right" : "left";
  const tab = panel && isZoneShown(panel, ui.contextSurfaceZones, other) ? resolveZoneActiveTab(panel, ui.contextSurfaceZones, other) : null;
  const width = panel && tab ? sideZoneWidth(panel, tab, other, ui) : 0;
  return other === "right" && width === 0 && slot.workStatusReserved && !slot.chatCovered ? WORK_STATUS_COLUMN_WIDTH : width;
}
