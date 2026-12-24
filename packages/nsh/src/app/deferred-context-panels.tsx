import { signal, View } from "nsh";
import type { JSX } from "nsh";

import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useGuestTabsInScope } from "@/hooks/useGuestSurfaces";
import { getZoneView, isZoneShown, resolveZoneActiveTab, showsFileTreeOnly } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { useRightSlotStore } from "../ported/components/layout/rightSlot";
import { memo, track } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { CLOSED_ZONE_SIZE, contextZoneSize, expandedChatSizeOf } from "../ui/context-panel-size";
import { loadSurface } from "./load-surface";
import { otherSideReserved } from "./other-side-zone";

export type ContextPanelSlot = {
  zone: ContextZone;
  availableSize?: number;
  variant?: "center" | "side";
  detached?: boolean;
  onDetach?: () => void;
};

function ContextZoneSpace(props: Pick<ContextPanelSlot, "zone" | "availableSize" | "detached">) {
  const panel = useHook(() => {
    const directory = useEffectiveDirectory();
    const key = directory ? normalizeContextPanelDirectoryKey(directory) : "";
    return useGuestTabsInScope(useUIStore((state) => (key ? state.contextPanelByDirectory[key] : undefined)));
  });
  const size = memo(() => {
    const ui = track(useUIStore);
    const slot = track(useRightSlotStore);
    const zone = props.zone;
    const shown = panel();
    const vertical = zone === "bottom";
    const tab = shown && !props.detached && !(vertical && slot.chatCovered) && isZoneShown(shown, ui.contextSurfaceZones, zone)
      ? resolveZoneActiveTab(shown, ui.contextSurfaceZones, zone)
      : null;
    if (!shown || !tab) return CLOSED_ZONE_SIZE[zone];
    const treeOnly = !vertical && showsFileTreeOnly(shown, tab, ui);
    const expanded = getZoneView(shown, zone).expanded && !treeOnly;
    return contextZoneSize({
      vertical,
      treeWidth: treeOnly ? ui.contextEditorTreeWidth : null,
      expanded,
      size: ui.contextZoneSizes[zone],
      available: props.availableSize === undefined ? undefined : props.availableSize - otherSideReserved(zone, shown, ui, slot),
      expandedChatSize: expandedChatSizeOf(zone, ui.contextZoneExpandedChatSizes[zone], ui.sidebarWidth),
    });
  });
  return (
    <View
      testID={`context-zone-space-${props.zone}`}
      class={`shrink-0 ${props.zone === "bottom" ? "w-full" : "h-full"}`}
      style={props.zone === "bottom" ? { height: size(), maxHeight: "100%" } : { width: size(), maxWidth: "100%" }}
    />
  );
}

export function deferredContextPanels<T>(needed: () => boolean, load: () => Promise<T>, render: (surfaces: T, panel: ContextPanelSlot) => JSX.Element) {
  const failed = signal(false);
  const surfaces = loadSurface(needed, load, () => failed.set(true));
  return (panel: ContextPanelSlot): JSX.Element => <>{() => {
    const loaded = surfaces();
    if (loaded) return render(loaded, panel);
    if (panel.variant) return null;
    if (failed()) {
      const size = CLOSED_ZONE_SIZE[panel.zone];
      return <View class="shrink-0" style={panel.zone === "bottom" ? { height: size } : { width: size }} />;
    }
    return <ContextZoneSpace zone={panel.zone} availableSize={panel.availableSize} detached={panel.detached} />;
  }}</>;
}
