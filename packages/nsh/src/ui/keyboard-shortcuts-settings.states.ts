export type KeyboardShortcutsSettingsState = { id: string; width: number; direction: "ltr" | "rtl" };

export const KEYBOARD_SHORTCUT_OVERRIDES = {
  new_chat: "mod+shift+k",
  toggle_terminal: "__unassigned__",
};

export const keyboardShortcutsSettingsStates: readonly KeyboardShortcutsSettingsState[] = [
  { id: "keyboard-shortcuts-settings", width: 640, direction: "ltr" },
];
