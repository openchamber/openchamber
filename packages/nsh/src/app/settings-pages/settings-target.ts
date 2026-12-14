import { colorScheme, computed, untracked } from "nsh";
import { useContext } from "react";

import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { isVSCodeRuntime } from "@/lib/desktop";
import { locationOf } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { captureSettingsDirectory, captureSettingsTarget, selectSettingsTarget, settingsTarget, useSettingsTarget } from "@/lib/settings/machine-target";
import type { SettingsTargetArea } from "@/lib/settings/machine-target";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";

import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { useConfirmDialog } from "../../ui/confirm-dialog";
import type { ConfirmRequest } from "../../ui/confirm-dialog";
import type { SettingsProjectSelectorProps } from "../../ui/settings-project-selector";

export async function confirmSnippetReplacement(confirm: (request: ConfirmRequest) => Promise<boolean>): Promise<boolean> {
  const store = getSettingsSnippetsStore();
  const { editorDraft, selectedSnippetName } = store.getState();
  if (!editorDraft) return true;
  const discard = await confirm({
    title: t("settings.snippets.sidebar.dialog.discardTitle"),
    message: t("settings.snippets.sidebar.dialog.discardDescription", { name: selectedSnippetName ?? "" }),
    action: t("settings.snippets.sidebar.dialog.discard"),
  });
  if (!discard || getSettingsSnippetsStore() !== store || store.getState().editorDraft !== editorDraft) return false;
  store.getState().setEditorDraft(null);
  return true;
}

export async function chooseSettingsTarget(
  area: SettingsTargetArea,
  machine: string | null,
  directory: string | null,
  confirmReplacement: () => Promise<boolean>,
): Promise<void> {
  const current = settingsTarget(area);
  if (current.machine === machine && current.directory === directory) return;
  const active = captureSettingsTarget(area);
  if (area === "library" && (!await confirmReplacement() || !active())) return;
  selectSettingsTarget(area, machine, directory);
}

export function settingsTheme() {
  const themeSystem = useHook(() => useContext(ThemeSystemContext));
  return () => themeSystem()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark");
}

export function settingsTargetHost(
  area: SettingsTargetArea,
  scope: "checkout" | "machine" = "checkout",
  confirmPageReplacement?: (confirm: (request: ConfirmRequest) => Promise<boolean>) => Promise<boolean>,
) {
  const target = useHook(() => useSettingsTarget(area, scope));
  const projects = select(useProjectsStore, (state) => state.projects);
  const ordered = useHook(() => useProjectsInSidebarOrder(projects()));
  const nodes = select(useNodesStore, (state) => state.nodes);
  const theme = settingsTheme();
  const vscode = isVSCodeRuntime();
  const { confirm, dialog } = useConfirmDialog({ get cancel() { return t("dialog.common.actions.cancel"); } }, `settings-target-${area}-confirm`);
  const choose = (selectedArea: SettingsTargetArea, machine: string | null, directory: string | null) =>
    chooseSettingsTarget(selectedArea, machine, directory, async () =>
      (!confirmPageReplacement || await confirmPageReplacement(confirm)) && await confirmSnippetReplacement(confirm));

  const projectSelector = computed((): SettingsProjectSelectorProps => {
    const current = target();
    const node = current.machine ? nodes().get(current.machine) : null;
    const checkout = (path: string) => ({
      id: path, path, label: node?.projects.find((project) => project.directory === path)?.name || locationOf(path).path,
    });
    const projectChoices = current.machine
      ? [...new Set(current.directories)].map(checkout)
      : ordered().filter((project) => locationOf(project.path).kind === "local");
    return {
      area,
      target: current,
      projectChoices,
      activeCheckout: current.directory ? checkout(current.directory) : undefined,
      onSelectTarget: (selectedArea, machine, directory) => void choose(selectedArea, machine, directory),
      theme: theme(),
      isVSCode: vscode,
    };
  });

  const scopeKey = computed(() => JSON.stringify([getRuntimeKey(), target().routeDirectory]));
  const routeDirectory = () => target().routeDirectory;

  const scopedDirectory = computed((): (() => string | null) | null => {
    if (vscode) return null;
    scopeKey();
    return untracked(() => captureSettingsDirectory(area, routeDirectory()));
  });

  return { target, projectSelector, theme, vscode, scopeKey, routeDirectory, scopedDirectory, choose, dialog };
}
