import type { Accessor } from "nsh";

import type { OpenChamberSection } from "@/components/sections/openchamber/types";
import { formatShortcutForDisplay, isMenuAcceleratorCombo, isRiskyBrowserShortcut } from "@/lib/shortcuts/bindings";
import { normalizeCombo, UNASSIGNED_SHORTCUT } from "@/lib/shortcuts/combo";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import {
  getCustomizableShortcutActions,
  getEffectiveShortcutBinding,
  getShortcutBindingConflicts,
  isShortcutAvailable,
  isSingleChordShortcut,
  shortcutMatchesRecordedCombo,
} from "@/lib/shortcuts/schema";

import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { desktopShortcutsBridge } from "../desktop-bridge";
import { appearanceData } from "./appearance";
import { chatData } from "./chat";
import { generalData } from "./general";
import { notificationsData } from "./notifications";
import { sessionsData } from "./sessions";
import { spacesData } from "./spaces";
import { tunnelData } from "./tunnel";
import { voiceData } from "./voice";

const NONE: Accessor<OpenChamberChildSettings> = () => ({});
const SHORTCUTS: OpenChamberChildSettings = {
  shortcuts: {
    desktop: desktopShortcutsBridge(),
    shortcuts: {
      formatShortcutForDisplay,
      getCustomizableShortcutActions,
      getEffectiveShortcutBinding,
      getShortcutBindingConflicts,
      isMenuAcceleratorCombo,
      isRiskyBrowserShortcut,
      isShortcutAvailable,
      isSingleChordShortcut,
      normalizeCombo,
      shortcutMatchesRecordedCombo,
      shortcutRegistry,
      UNASSIGNED_SHORTCUT,
    },
  },
};

export function openChamberChildSettings(section: OpenChamberSection): Accessor<OpenChamberChildSettings> {
  switch (section) {
    case "general": return generalData();
    case "visual": return appearanceData();
    case "chat": return chatData();
    case "notifications": return notificationsData();
    case "sessions": return sessionsData();
    case "shortcuts": return () => SHORTCUTS;
    case "voice": return voiceData();
    case "tunnel": return tunnelData();
    case "spaces": return spacesData();
    default: return NONE;
  }
}
