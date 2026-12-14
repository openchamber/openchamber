import type { JSX } from "nsh";

import type { ShortcutActionId } from "@/lib/shortcuts";

import { Icon } from "./icon";

type AppearanceKey = "commandPalette.item.cycleTheme" | "commandPalette.item.toggleReasoningTraces";
type Action = () => void | boolean;

type AppearanceCommand = {
  id: string;
  title: string;
  icon: JSX.Element;
  shortcutId: ShortcutActionId;
  searchText: string;
  secondary: true;
  onSelect: () => void;
};

type AppearanceActions = {
  invokeShortcut?: (id: ShortcutActionId) => boolean | void;
  toggleReasoningTraces?: Action;
};

export function appearanceCommands(
  t: (key: AppearanceKey) => string,
  run: (fn: Action) => () => void,
  actions: AppearanceActions = {},
): AppearanceCommand[] {
  const cycleThemeTitle = t("commandPalette.item.cycleTheme");
  const reasoningTitle = t("commandPalette.item.toggleReasoningTraces");
  return [
    {
      id: "cycle-theme",
      secondary: true,
      title: cycleThemeTitle,
      icon: <Icon name="palette" class="me-2 h-4 w-4" />,
      shortcutId: "cycle_theme",
      searchText: cycleThemeTitle,
      onSelect: run(() => {
        actions.invokeShortcut?.("cycle_theme");
      }),
    },
    {
      id: "toggle-reasoning-traces",
      secondary: true,
      title: reasoningTitle,
      icon: <Icon name="brain-ai-3" class="me-2 h-4 w-4" />,
      shortcutId: "toggle_reasoning_traces",
      searchText: reasoningTitle,
      onSelect: run(() => actions.toggleReasoningTraces?.()),
    },
  ];
}
