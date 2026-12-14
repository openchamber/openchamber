import type { Accessor } from "nsh";

import { useGuestSurfaces, usePhoneGuestPanelModes } from "@/hooks/useGuestSurfaces";
import { useGuestBadgeStore } from "@/lib/guests/badge-store";
import { pluginIdFromMode } from "@/lib/surfaces/modes";

import { useHook } from "../../state/hooks/use-hook";
import type { MobileGuestTab } from "../../ui/mobile-workspace-drawer";

export function phoneGuestTabs(): Accessor<readonly MobileGuestTab[]> {
  return useHook(() => {
    const modes = usePhoneGuestPanelModes();
    const surfaces = useGuestSurfaces();
    const badges = useGuestBadgeStore((state) => state.countByGuest);
    return modes.flatMap((mode) => {
      const surface = surfaces.find((entry) => entry.mode === mode);
      if (!surface) return [];
      return [{ mode, label: surface.label ?? pluginIdFromMode(mode), icon: surface.icon, iconSrc: surface.iconSrc, count: badges[pluginIdFromMode(mode)] ?? 0 }];
    });
  });
}
