import { platform, View } from "nsh";

import type { DesktopQuakeMode } from "@/components/sections/openchamber/useDesktopQuakeMode";
import type { CustomizableShortcutAction } from "@/lib/shortcuts";

import { DesktopQuakeModeSettings, type QuakeShortcutsModule } from "../../src/ui/desktop-quake-mode-settings";
import { desktopQuakeModeSettingsStates, type DesktopQuakeModeSettingsState } from "../../src/ui/desktop-quake-mode-settings.states";
import { probe } from "../probe";

const UNASSIGNED = "__unassigned__";
const MODIFIER_ORDER = ["mod", "ctrl", "super", "shift", "alt"];
const MAC_MODIFIERS = new Map([["mod", "⌘"], ["ctrl", "⌃"], ["super", "Super"], ["shift", "⇧"], ["alt", "⌥"]]);
const WINDOWS_MODIFIERS = new Map([["mod", "Ctrl"], ["ctrl", "Ctrl"], ["super", "Win"], ["shift", "Shift"], ["alt", "Alt"]]);
const OTHER_MODIFIERS = new Map([["mod", "Ctrl"], ["ctrl", "Ctrl"], ["super", "Super"], ["shift", "Shift"], ["alt", "Alt"]]);
const KEY_LABELS = new Map([
  ["comma", ","],
  ["period", "."],
  ["minus", "-"],
  ["plus", "+"],
  ["enter", "Enter"],
  ["escape", "Esc"],
  ["tab", "Tab"],
  ["space", "Space"],
  ["backspace", "⌫"],
  ["delete", "⌦"],
  ["arrowup", "↑"],
  ["arrowdown", "↓"],
  ["arrowleft", "←"],
  ["arrowright", "→"],
  ["home", "Home"],
  ["end", "End"],
  ["pageup", "Page Up"],
  ["pagedown", "Page Down"],
]);

const modifierLabels = () => {
  if (platform.os === "macos" || platform.os === "ios") return MAC_MODIFIERS;
  if (platform.os === "windows") return WINDOWS_MODIFIERS;
  return OTHER_MODIFIERS;
};

const formatChord = (chord: string) => {
  const parts = chord.split("+").map((part) => part.trim().toLowerCase()).filter(Boolean);
  const labels = modifierLabels();
  const held = MODIFIER_ORDER.filter((modifier) => parts.includes(modifier)).map((modifier) => labels.get(modifier) ?? "");
  const key = parts.filter((part) => !MODIFIER_ORDER.includes(part)).join("");
  return [...held, key ? KEY_LABELS.get(key) ?? key.toUpperCase() : ""].filter(Boolean).join(" + ");
};

const QUAKE_ACTION = {
  id: "quake_mode_global",
  category: "desktop",
  defaultBinding: UNASSIGNED,
  customizable: true,
  settingsLabelKey: "settings.openchamber.keyboardShortcuts.action.quake_mode_global.label",
} as const;

const shortcuts: QuakeShortcutsModule = {
  UNASSIGNED_SHORTCUT: UNASSIGNED,
  formatShortcutForDisplay: (combo, unassignedLabel = "Unassigned") => (
    combo === UNASSIGNED || !combo ? unassignedLabel : combo.split(" ").map(formatChord).join(", ")
  ),
  // SAFETY: QUAKE_ACTION is the quake_mode_global entry of packages/ui's lib/shortcuts/config.ts, field for field.
  getCustomizableShortcutActions: () => [QUAKE_ACTION as CustomizableShortcutAction],
};

function quakeFor(state: DesktopQuakeModeSettingsState): DesktopQuakeMode {
  return {
    ...state.quake,
    setEnabled: (enabled: boolean) => probe(`${state.id}:enabled:${enabled}`)(),
    setHeight: (fraction: number) => probe(`${state.id}:height:${fraction}`)(),
    saveShortcut: async (combo: string | null) => {
      probe(`${state.id}:shortcut:${combo ?? "default"}`)();
      return true;
    },
    release: () => probe(`${state.id}:release`)(),
  };
}

export function DesktopQuakeModeSettingsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {desktopQuakeModeSettingsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <DesktopQuakeModeSettings
            testID={state.id}
            quake={quakeFor(state)}
            miniChatCombo={state.miniChatCombo}
            setShortcutOverride={(actionId: string, combo: string) => probe(`${state.id}:override:${actionId}:${combo}`)()}
            onReleaseMiniChatShortcut={probe(`${state.id}:release-mini-chat`)}
            shortcuts={shortcuts}
            updateDesktopSettings={async () => ({ ok: true })}
          />
        </View>
      ))}
    </View>
  );
}
