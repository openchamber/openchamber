import type { IconName } from "./icons";
import type { SettingsCardTone } from "./settings-cards";

type Direction = "ltr" | "rtl";

export type FixtureAction = {
  labelKey: "settings.common.actions.delete" | "settings.common.actions.rename";
  icon?: IconName;
  destructive?: boolean;
};

export type SettingsCardFixtureState = {
  kind: "card";
  id: string;
  width: number;
  direction: Direction;
  icon: IconName;
  title: string;
  subtitle?: string;
  description?: boolean;
  pills?: readonly { tone: SettingsCardTone; text: string }[];
  footerKind?: boolean;
  projectChip?: boolean;
  muted?: boolean;
  openable?: boolean;
  actions?: readonly FixtureAction[];
  control?: boolean;
};

export type SettingsPillState = { kind: "pill"; id: string; width: number; direction: Direction; tone: SettingsCardTone; text: string };
export type SettingsChipState = { kind: "chip"; id: string; width: number; direction: Direction };
export type SettingsAddCardState = { kind: "add"; id: string; width: number; direction: Direction; hint: boolean };
export type SettingsSearchState = { kind: "search"; id: string; width: number; direction: Direction; value: string; compact: boolean };
export type SettingsToolbarState = { kind: "toolbar"; id: string; width: number; direction: Direction; search: boolean };
export type SettingsBackState = { kind: "back"; id: string; width: number; direction: Direction };
export type SettingsIconState = { kind: "icon"; id: string; width: number; direction: Direction; name: IconName };

export type SettingsCardsState =
  | SettingsCardFixtureState
  | SettingsPillState
  | SettingsChipState
  | SettingsAddCardState
  | SettingsSearchState
  | SettingsToolbarState
  | SettingsBackState
  | SettingsIconState;

const DELETE: FixtureAction = { labelKey: "settings.common.actions.delete", icon: "delete-bin", destructive: true };
const RENAME: FixtureAction = { labelKey: "settings.common.actions.rename" };

export const settingsCardsStates: readonly SettingsCardsState[] = [
  { kind: "card", id: "card-plain", width: 320, direction: "ltr", icon: "plug", title: "opencode-notifier" },
  { kind: "card", id: "card-open", width: 320, direction: "ltr", icon: "plug", title: "opencode-wakatime", subtitle: "opencode-wakatime@1.4.2", footerKind: true, openable: true },
  { kind: "add", id: "add-card", width: 320, direction: "ltr", hint: true },
  { kind: "back", id: "back", width: 200, direction: "ltr" },
  { kind: "search", id: "search-empty", width: 480, direction: "ltr", value: "", compact: false },
  { kind: "card", id: "card-actions", width: 320, direction: "ltr", icon: "file-text", title: "format.ts", footerKind: true, openable: true, actions: [DELETE] },
  { kind: "card", id: "card-full", width: 320, direction: "ltr", icon: "file-text", title: "notify.ts", description: true, pills: [{ tone: "success", text: "Loaded" }, { tone: "neutral", text: "npm" }], footerKind: true, projectChip: true, openable: true, actions: [RENAME, DELETE], control: true },
  { kind: "card", id: "card-actions-no-open", width: 320, direction: "ltr", icon: "file-text", title: "delete.ts", footerKind: true, actions: [DELETE] },
  { kind: "card", id: "card-actions-control", width: 320, direction: "ltr", icon: "plug", title: "opencode-agent", footerKind: true, actions: [DELETE], control: true },
  { kind: "card", id: "card-open-control", width: 320, direction: "ltr", icon: "plug", title: "opencode-goal", footerKind: true, openable: true, control: true },
  { kind: "card", id: "card-control", width: 320, direction: "ltr", icon: "plug", title: "opencode-skills", footerKind: true, control: true },
  { kind: "card", id: "card-muted", width: 320, direction: "ltr", icon: "plug", title: "opencode-blocked", subtitle: "file:///work/plugins/opencode-blocked", muted: true, pills: [{ tone: "error", text: "Failed to load" }], control: true },
  { kind: "card", id: "card-long", width: 240, direction: "ltr", icon: "plug", title: "a-plugin-with-a-very-long-package-name-that-truncates", subtitle: "@scope/a-plugin-with-a-very-long-package-name-that-truncates@0.0.1", pills: [{ tone: "warning", text: "Update available for this plugin" }, { tone: "info", text: "Beta" }], footerKind: true, openable: true },
  { kind: "card", id: "card-rtl", width: 320, direction: "rtl", icon: "plug", title: "opencode-notifier", footerKind: true, projectChip: true, openable: true, actions: [DELETE], control: true },
  { kind: "card", id: "card-open-rtl", width: 320, direction: "rtl", icon: "plug", title: "opencode-rtl", footerKind: true, openable: true },
  { kind: "add", id: "add-card-no-hint", width: 320, direction: "ltr", hint: false },
  { kind: "add", id: "add-card-rtl", width: 320, direction: "rtl", hint: true },
  { kind: "search", id: "search-value", width: 480, direction: "ltr", value: "wakatime", compact: false },
  { kind: "search", id: "search-compact-rtl", width: 480, direction: "rtl", value: "", compact: true },
  { kind: "toolbar", id: "toolbar", width: 480, direction: "ltr", search: true },
  { kind: "toolbar", id: "toolbar-narrow", width: 200, direction: "ltr", search: true },
  { kind: "toolbar", id: "toolbar-rtl", width: 480, direction: "rtl", search: true },
  { kind: "toolbar", id: "toolbar-no-search", width: 480, direction: "ltr", search: false },
  { kind: "back", id: "back-rtl", width: 200, direction: "rtl" },
  { kind: "pill", id: "pill-success", width: 200, direction: "ltr", tone: "success", text: "Loaded" },
  { kind: "pill", id: "pill-warning", width: 200, direction: "ltr", tone: "warning", text: "Update" },
  { kind: "pill", id: "pill-error", width: 200, direction: "ltr", tone: "error", text: "Failed" },
  { kind: "pill", id: "pill-info", width: 200, direction: "ltr", tone: "info", text: "Beta" },
  { kind: "pill", id: "pill-neutral", width: 200, direction: "ltr", tone: "neutral", text: "npm" },
  { kind: "pill", id: "pill-long", width: 200, direction: "ltr", tone: "warning", text: "A long status that is cut at the pill's maximum width" },
  { kind: "chip", id: "chip", width: 200, direction: "ltr" },
  { kind: "icon", id: "card-icon", width: 200, direction: "ltr", name: "plug" },
];
