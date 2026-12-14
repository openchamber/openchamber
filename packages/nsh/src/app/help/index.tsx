import {
  formatShortcutForDisplay,
  getEffectiveShortcutCombo,
  getEffectiveShortcutPrefix,
  getShortcutAction,
  isShortcutAvailable,
} from "@/lib/shortcuts";
import type { ShortcutActionId } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { translateUi } from "../../lib/i18n/ui-translate";
import type { I18nKey } from "../../lib/i18n";
import { select, snapshot } from "../../state/bind";
import { HelpDialog } from "../../ui/help-dialog/help-dialog";
import type { ShortcutRow, ShortcutSection } from "../../ui/help-dialog/help-dialog";
import type { IconName } from "../../ui/icon";

type HelpItem = {
  id?: ShortcutActionId;
  keys?: string[];
  descriptionKey?: I18nKey;
  icon: IconName | null;
};

type HelpSection = {
  categoryKey: I18nKey;
  column: "left" | "right";
  items: HelpItem[];
};

const item = (id: ShortcutActionId, icon: IconName, descriptionKey?: I18nKey): HelpItem => ({ id, icon, descriptionKey });

function helpSections(overrides: Record<string, string>): HelpSection[] {
  const prefix = (id: ShortcutActionId) => formatShortcutForDisplay(getEffectiveShortcutPrefix(id, overrides));
  return [
    {
      categoryKey: "helpDialog.section.navigationCommands",
      column: "left",
      items: [
        item("open_command_palette", "command", "helpDialog.item.openCommandPalette"),
        item("open_help", "question", "helpDialog.item.showKeyboardShortcuts"),
        item("toggle_sidebar", "layout-left", "helpDialog.item.toggleSessionSidebar"),
        item("add_selection_to_chat", "add", "helpDialog.item.addSelectionToChat"),
        item("cycle_agent", "ai-agent", "helpDialog.item.cycleAgent"),
        item("search_prompt_history", "history", "helpDialog.item.searchPromptHistory"),
        item("open_model_selector", "ai-generate-2", "helpDialog.item.openModelSelector"),
        { keys: ["↑↓"], descriptionKey: "helpDialog.item.navigateModels", icon: "ai-generate-2" },
        { keys: ["←→"], descriptionKey: "helpDialog.item.adjustThinkingMode", icon: "brain-ai-3" },
        item("cycle_thinking_variant", "brain-ai-3", "helpDialog.item.cycleThinkingVariant"),
        item("new_window", "window", "helpDialog.item.newWindow"),
      ],
    },
    {
      categoryKey: "helpDialog.section.sessionManagement",
      column: "right",
      items: [
        item("new_chat", "add", "helpDialog.item.createNewSession"),
        item("new_chat_worktree", "git-branch", "helpDialog.item.createNewWorktreeDraft"),
        item("new_lead", "lead", "helpDialog.item.createNewLead"),
        item("open_draft_project_picker", "folder"),
        item("open_draft_worktree_picker", "git-branch"),
        item("open_session_list", "list-unordered"),
        item("open_new_worktree_dialog", "git-branch"),
        item("add_project", "folder-add"),
        item("focus_input", "text", "helpDialog.item.focusChatInput"),
        item("toggle_prompt_navigator", "list-unordered", "helpDialog.item.togglePromptNavigator"),
        item("abort_run", "close-circle", "helpDialog.item.abortActiveRun"),
        item("background_session_work", "arrow-up-double"),
        item("toggle_selection_mode", "checkbox-multiple"),
        item("toggle_chats_section", "text"),
        item("toggle_pinned_section", "pushpin"),
        item("toggle_work_section", "eye"),
        item("toggle_detailed_rows", "list-unordered"),
        item("pin_current_session", "pushpin"),
        item("copy_current_session_id", "file-copy"),
        item("toggle_work_current_session", "checkbox-circle"),
        item("toggle_session_goal", "target"),
        item("open_multi_run", "git-merge"),
      ],
    },
    {
      categoryKey: "helpDialog.section.panels",
      column: "right",
      items: [
        item("toggle_terminal", "window", "helpDialog.item.toggleTerminalDock"),
        item("toggle_context_panel_expanded", "layout-right", "helpDialog.item.toggleContextPanelExpanded"),
        item("collapse_sessions_all", "contract-up-down"),
        item("expand_sessions_all", "expand-up-down"),
        item("open_notes", "sticky-note"),
        item("open_todos", "checkbox-circle"),
        item("show_context_usage", "pie-chart"),
        { keys: [`${prefix("switch_context_surface")} + 1...0`], descriptionKey: "helpDialog.item.switchContextSurface", icon: "layout-right" },
        { keys: [`${prefix("switch_session_tab")} + 1...9`], descriptionKey: "helpDialog.item.switchSessionTab", icon: "layout-right" },
      ],
    },
    {
      categoryKey: "helpDialog.section.interface",
      column: "left",
      items: [
        item("cycle_theme", "palette", "helpDialog.item.cycleTheme"),
        item("toggle_reasoning_traces", "brain-ai-3"),
        item("toggle_services_menu", "stack", "helpDialog.item.toggleServicesMenu"),
        item("toggle_source_board", "git-pull-request", "helpDialog.item.toggleSourceBoard"),
        item("open_project_actions", "play", "helpDialog.item.openProjectActions"),
        item("open_settings", "settings-3", "helpDialog.item.openSettings"),
        item("open_archive", "archive"),
        item("open_overview", "compass-3"),
        item("show_opencode_status", "pulse"),
        item("reload_ui", "refresh"),
        item("restart_opencode", "restart"),
        item("toggle_list_grouping", "layout-right"),
        item("toggle_project_display", "folder"),
        item("cycle_project_sort", "list-unordered"),
      ],
    },
  ];
}

function helpShortcutRows(section: HelpSection, overrides: Record<string, string>, overviewAvailable: boolean): ShortcutRow[] {
  const unassigned = t("settings.openchamber.keyboardShortcuts.unassigned");
  const rows: ShortcutRow[] = [];
  for (const entry of section.items) {
    const action = entry.id ? getShortcutAction(entry.id) : undefined;
    const descriptionKey = entry.descriptionKey ?? (action?.customizable ? action.settingsLabelKey : undefined);
    if (!descriptionKey || (action && !isShortcutAvailable(action, overviewAvailable))) continue;
    if (entry.id && !getEffectiveShortcutCombo(entry.id, overrides)) continue;
    const keys = entry.id
      ? [formatShortcutForDisplay(getEffectiveShortcutCombo(entry.id, overrides), unassigned)]
      : entry.keys ?? [];
    rows.push({ id: entry.id ?? descriptionKey, icon: entry.icon, label: translateUi(descriptionKey), keys });
  }
  return rows;
}

export function HelpDialogHost() {
  const open = select(useUIStore, (state) => state.isHelpDialogOpen);
  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const overviewAvailable = select(useUIStore, (state) => state.overviewFeatureAvailable);
  const sections = (): ShortcutSection[] =>
    helpSections(overrides()).map((section) => ({
      title: translateUi(section.categoryKey),
      column: section.column,
      items: helpShortcutRows(section, overrides(), overviewAvailable()),
    }));
  const tips = () => [
    t("helpDialog.proTips.commandPalette", {
      shortcut: formatShortcutForDisplay(
        getEffectiveShortcutCombo("open_command_palette", overrides()),
        t("settings.openchamber.keyboardShortcuts.unassigned"),
      ),
    }),
    t("helpDialog.proTips.recentSessions"),
    t("helpDialog.proTips.leaderSequences"),
  ];
  return (
    <HelpDialog
      open={open()}
      onOpenChange={(next) => snapshot(useUIStore).setHelpDialogOpen(next)}
      sections={sections()}
      tips={tips()}
    />
  );
}
