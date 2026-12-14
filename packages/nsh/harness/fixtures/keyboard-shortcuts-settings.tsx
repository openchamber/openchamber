import { View } from "nsh";

import type { CustomizableShortcutAction, ShortcutCombo } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { KeyboardShortcutsSettings, type KeyboardShortcutsModule } from "../../src/ui/keyboard-shortcuts-settings";
import { KEYBOARD_SHORTCUT_OVERRIDES, keyboardShortcutsSettingsStates } from "../../src/ui/keyboard-shortcuts-settings.states";
import { probe } from "../probe";
import { SHORTCUT_CATALOG } from "./keyboard-shortcuts-catalog";

const UNASSIGNED = "__unassigned__";
const MODIFIERS = ["mod", "ctrl", "super", "shift", "alt"];
const MODIFIER_LABELS = new Map([["mod", "Ctrl"], ["ctrl", "Ctrl"], ["super", "Super"], ["shift", "Shift"], ["alt", "Alt"]]);
const KEY_LABELS = new Map([
  ["comma", ","], ["period", "."], ["minus", "-"], ["plus", "+"], ["enter", "Enter"], ["escape", "Esc"], ["tab", "Tab"],
  ["space", "Space"], ["backspace", "⌫"], ["delete", "⌦"], ["arrowup", "↑"], ["arrowdown", "↓"], ["arrowleft", "←"],
  ["arrowright", "→"], ["home", "Home"], ["end", "End"], ["pageup", "Page Up"], ["pagedown", "Page Down"],
]);

const normalizeChord = (chord: string) => {
  const parts = chord.toLowerCase().split("+").map((part) => part.trim()).filter(Boolean);
  const modifiers = MODIFIERS.filter((modifier) => parts.includes(modifier));
  const key = parts.filter((part) => !MODIFIERS.includes(part)).at(-1) ?? "";
  return [...modifiers, key].filter(Boolean).join("+");
};

const normalizeCombo = (combo: ShortcutCombo): ShortcutCombo => {
  if (combo === UNASSIGNED) return UNASSIGNED;
  const chords = combo.trim().replace(/\s*\+\s*/g, "+").split(/\s+/).filter(Boolean);
  if (chords.length === 0 || chords.length > 2) return "";
  return chords.map(normalizeChord).join(" ");
};

const formatShortcutForDisplay = (combo: ShortcutCombo, unassignedLabel = "Unassigned") => {
  if (combo === UNASSIGNED) return unassignedLabel;
  const normalized = normalizeCombo(combo);
  if (!normalized) return unassignedLabel;
  return normalized.split(" ").map((chord) => chord.split("+").map((part) => MODIFIER_LABELS.get(part) ?? KEY_LABELS.get(part) ?? part.toUpperCase()).join(" + ")).join(", ");
};

const effectiveBinding = (action: { id: string; defaultBinding: ShortcutCombo }, overrides?: Record<string, ShortcutCombo>) => {
  const override = overrides?.[action.id];
  if (override !== undefined) return override;
  return action.defaultBinding === UNASSIGNED ? "" : action.defaultBinding;
};

// SAFETY: SHORTCUT_CATALOG is the customizable entries of packages/ui's lib/shortcuts/config.ts, field for field.
const catalog = SHORTCUT_CATALOG as readonly CustomizableShortcutAction[];

const shortcuts: KeyboardShortcutsModule = {
  UNASSIGNED_SHORTCUT: UNASSIGNED,
  normalizeCombo,
  formatShortcutForDisplay,
  getCustomizableShortcutActions: () => catalog,
  getEffectiveShortcutBinding: (action, overrides) => effectiveBinding(action, overrides),
  isShortcutAvailable: (action, overviewFeatureAvailable) => !(action.id === "open_overview" && !overviewFeatureAvailable) && !("nativeMenu" in action),
  isSingleChordShortcut: (action) => "singleChord" in action || "nativeMenu" in action,
  shortcutMatchesRecordedCombo: (action, recorded, overrides) => normalizeCombo(effectiveBinding(action, overrides)) === recorded,
  shortcutRegistry: { suspend: () => { probe("suspend")(); return () => probe("resume")(); } },
};

export function KeyboardShortcutsSettingsFixture() {
  useUIStore.setState({ shortcutOverrides: { ...KEYBOARD_SHORTCUT_OVERRIDES }, overviewFeatureAvailable: false });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {keyboardShortcutsSettingsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <KeyboardShortcutsSettings
            testID={id}
            shortcuts={shortcuts}
            updateDesktopSettings={async (changes) => {
              probe(`persist:${Object.entries(changes.shortcutOverrides ?? {}).map(([key, value]) => `${key}=${value}`).join(",")}`)();
              return { ok: true };
            }}
          />
        </View>
      ))}
    </View>
  );
}
