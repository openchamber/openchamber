import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { SettingsCheckboxRow, SettingsSection } from "./settings-section";

export function FinishedWorktreesSettings() {
  return (
    <SettingsSection
      settingsItem="sessions.finished-worktrees-section"
      title={t("settings.openchamber.finishedWorktrees.title")}
      info={t("settings.openchamber.finishedWorktrees.info")}
    >
      <SettingsCheckboxRow
        settingsItem="sessions.worktree-archive-on-done"
        checked={useUIStore((state) => state.worktreeArchiveOnDoneEnabled)}
        onChange={(checked: boolean) => useUIStore.getState().setWorktreeArchiveOnDoneEnabled(checked)}
        label={t("settings.openchamber.finishedWorktrees.field.archiveOnDone")}
      />
      <SettingsCheckboxRow
        settingsItem="sessions.merged-worktree-cleanup"
        checked={useUIStore((state) => state.mergedWorktreeCleanupEnabled)}
        onChange={(checked: boolean) => useUIStore.getState().setMergedWorktreeCleanupEnabled(checked)}
        label={t("settings.openchamber.mergedWorktreeCleanup.field.enable")}
      />
    </SettingsSection>
  );
}
