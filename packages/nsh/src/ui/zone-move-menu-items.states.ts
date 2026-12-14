import type { ContextPanelMode } from "@/lib/surfaces/modes";
import type { ContextZone, ContextZonePlacement } from "@/lib/workspace/zones";

export type ZoneMoveMenuItemsState = {
  id: string;
  mode: ContextPanelMode;
  placement: ContextZonePlacement;
  destinations: readonly ContextZone[];
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "de" | "ar";
  open: boolean;
  isContextWindow?: boolean;
  disabled?: boolean;
};

const base: ZoneMoveMenuItemsState = {
  id: "zone-move-menu-items",
  mode: "terminal",
  placement: {},
  destinations: ["left", "bottom"],
  width: 320,
  direction: "ltr",
  locale: "en",
  open: true,
};

export const zoneMoveMenuItemsStates: readonly ZoneMoveMenuItemsState[] = [
  base,
  { ...base, id: "zone-move-menu-items-from-left", mode: "git", placement: { git: "left" }, destinations: ["bottom", "right"] },
  { ...base, id: "zone-move-menu-items-from-bottom", placement: { "*": "bottom" }, destinations: ["left", "right"] },
  { ...base, id: "zone-move-menu-items-detached", isContextWindow: true },
  { ...base, id: "zone-move-menu-items-disabled", disabled: true },
  { ...base, id: "zone-move-menu-items-closed", open: false },
  { ...base, id: "zone-move-menu-items-narrow", locale: "de", width: 208 },
  { ...base, id: "zone-move-menu-items-rtl", locale: "ar", direction: "rtl" },
];

export const zoneMoveMenuTriggerKey = "diffView.actions.moreActions";

export const zoneMoveMenuPopupWidth = (state: ZoneMoveMenuItemsState) => state.width - 40;
