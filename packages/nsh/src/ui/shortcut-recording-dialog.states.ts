import type { CustomizableShortcutAction, ShortcutBindingConflict } from "@/lib/shortcuts";

export { default as shortcutRecordingDialogInteractionStates } from "../../units/shortcut-recording-dialog/interactions.json";

export const focusInput = {
  id: "focus_input",
  category: "session",
  defaultBinding: "mod+i",
  customizable: true,
  settingsLabelKey: "settings.openchamber.keyboardShortcuts.action.focus_input.label",
} satisfies CustomizableShortcutAction;

export const addSelection = {
  id: "add_selection_to_chat",
  category: "session",
  defaultBinding: "mod+l",
  customizable: true,
  settingsLabelKey: "settings.openchamber.keyboardShortcuts.action.add_selection_to_chat.label",
} satisfies CustomizableShortcutAction;

export const overview = {
  id: "open_overview",
  category: "application",
  defaultBinding: "__unassigned__",
  customizable: true,
  settingsLabelKey: "settings.openchamber.keyboardShortcuts.action.open_overview.label",
} satisfies CustomizableShortcutAction;

const tabPrefix = {
  id: "switch_session_tab",
  category: "panels",
  defaultBinding: "mod",
  prefixStyle: true,
  customizable: true,
  settingsLabelKey: "settings.openchamber.keyboardShortcuts.action.switch_session_tab.label",
} satisfies CustomizableShortcutAction;

const nativeMenu = {
  id: "open_git_panel",
  category: "panels",
  defaultBinding: "mod+shift+g",
  nativeMenu: "all",
  customizable: true,
  settingsLabelKey: "settings.openchamber.keyboardShortcuts.action.open_git_panel.label",
} satisfies CustomizableShortcutAction;

export const abortRun = {
  id: "abort_run",
  category: "session",
  defaultBinding: "escape",
  customizable: false,
} satisfies ShortcutBindingConflict["action"];

export const RECORDING_UNIT = "shortcut-recording-dialog";

type RecordingFixture = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  action: CustomizableShortcutAction;
  initiallyOpen: boolean;
  overrides: Record<string, string>;
  overviewFeatureAvailable: boolean;
  maxChords?: number;
};

const base = {
  id: RECORDING_UNIT,
  width: 640,
  direction: "ltr",
  locale: "en",
  action: focusInput,
  initiallyOpen: true,
  overrides: {},
  overviewFeatureAvailable: false,
} satisfies RecordingFixture;

export const shortcutRecordingDialogStates: readonly RecordingFixture[] = [
  base,
  { ...base, id: `${RECORDING_UNIT}-closed`, initiallyOpen: false },
  { ...base, id: `${RECORDING_UNIT}-narrow`, width: 360 },
  { ...base, id: `${RECORDING_UNIT}-rtl`, locale: "ar", direction: "rtl", width: 360, action: addSelection },
  { ...base, id: `${RECORDING_UNIT}-single`, maxChords: 1 },
  { ...base, id: `${RECORDING_UNIT}-modifier-only`, action: tabPrefix },
  { ...base, id: `${RECORDING_UNIT}-native-menu`, action: nativeMenu, maxChords: 1 },
  { ...base, id: `${RECORDING_UNIT}-exact`, overrides: { [addSelection.id]: "x" }, maxChords: 1 },
  { ...base, id: `${RECORDING_UNIT}-prefix`, overrides: { [addSelection.id]: "x y" }, maxChords: 1 },
  { ...base, id: `${RECORDING_UNIT}-hidden`, overrides: { [overview.id]: "x y" } },
  { ...base, id: `${RECORDING_UNIT}-overview`, overrides: { [overview.id]: "x y" }, overviewFeatureAvailable: true, maxChords: 1 },
];

export function shortcutRecordingFixtureState(id: string): RecordingFixture {
  return shortcutRecordingDialogStates.find((state) => state.id === id) ?? base;
}
