import { effect, keymap, platform, untracked } from "nsh";

import { isMacOS } from "@/lib/utils";
import { activateSessionTabByIndex } from "@/lib/sessionTabs";
import { getEffectiveShortcutPrefix } from "@/lib/shortcuts/schema";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts/combo";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionTabsStore } from "@/stores/useSessionTabsStore";
import { useUIStore } from "@/stores/useUIStore";

import { capturedShortcutKeys, focusedField } from "../../host/focus";
import { followAltGr } from "../../host/page";
import { firesInTextField, toNshChord } from "../../host/shortcut-bridge";
import { memo, select } from "../../state/bind";
import { contextRailSurfaces, type ContextPanelRailProps } from "../../ui/context-panel-rail";

const onMac = platform.os === "macos" || (platform.os === "web" && isMacOS());
const altGrTypes = platform.os === "web" && !onMac ? followAltGr() : null;
const typesWithAltGr = (chord: string) => !onMac && chord.split("+").includes("alt");

const bindNumber = (prefix: string, digit: string, run: () => void): (() => void) | null => {
  if (!prefix || prefix === UNASSIGNED_SHORTCUT) return null;
  const chord = toNshChord(`${prefix}+${digit}`);
  const captured = capturedShortcutKeys();
  if (captured === null || captured?.has(chord)) return null;
  const altGr = typesWithAltGr(chord);
  const fromField = firesInTextField(chord) && (!altGr || (altGrTypes !== null && focusedField() !== null));
  const handler = () => {
    if (!shortcutRegistry.isSuspended() && !(altGr && altGrTypes?.())) run();
  };
  try {
    return keymap.bind(chord, handler, {
      when: fromField ? "always" : "notEditing",
      passThrough: altGr && fromField,
    });
  } catch {
    return null;
  }
};

export function NumberShortcuts(props: { rail: ContextPanelRailProps }) {
  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const tabsShown = select(useUIStore, (state) => state.sessionTabsEnabled);

  const tabIds = select(useSessionTabsStore, (state) => state.tabIds);
  const sessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const tabCount = memo(() => {
    if (!tabsShown()) return 0;
    const known = new Set(sessions().map((session) => session.id));
    return Math.min(9, tabIds().filter((id) => known.has(id)).length);
  });
  const surfaceCount = memo(() => (props.rail.directoryKey ? Math.min(10, contextRailSurfaces(props.rail).length) : 0));

  const openSurface = (index: number) => untracked(() => {
    const directory = props.rail.directoryKey;
    const surface = contextRailSurfaces(props.rail)[index];
    if (directory && surface) props.rail.onOpenSurface?.(directory, surface.mode);
  });

  effect(() => {
    const surfacePrefix = getEffectiveShortcutPrefix("switch_context_surface", overrides());
    const tabPrefix = getEffectiveShortcutPrefix("switch_session_tab", overrides());
    const stops: ((() => void) | null)[] = [];
    for (let order = 1; order <= tabCount(); order += 1) {
      stops.push(bindNumber(tabPrefix, String(order), () => void activateSessionTabByIndex(order - 1)));
    }
    for (let order = 1; order <= surfaceCount(); order += 1) {
      stops.push(bindNumber(surfacePrefix, String(order % 10), () => openSurface(order - 1)));
    }
    return () => stops.forEach((stop) => stop?.());
  });
  return null;
}
