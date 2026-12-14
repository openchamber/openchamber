import { host, platform, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { FinishedWorktreesSettings } from "../../src/ui/finished-worktrees-settings";
import { finishedWorktreesSettingsState } from "../../src/ui/finished-worktrees-settings.states";
import { probe } from "../probe";

export function FinishedWorktreesSettingsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const { id, width, direction, locale: language, worktreeArchiveOnDoneEnabled, mergedWorktreeCleanupEnabled } =
    finishedWorktreesSettingsState(String(host.params.state ?? host.params.unit ?? ""));
  const { setWorktreeArchiveOnDoneEnabled, setMergedWorktreeCleanupEnabled } = useUIStore.getState();
  useUIStore.setState({
    worktreeArchiveOnDoneEnabled,
    mergedWorktreeCleanupEnabled,
    setWorktreeArchiveOnDoneEnabled: (checked) => {
      probe(`archive-on-done:${checked}`)();
      setWorktreeArchiveOnDoneEnabled(checked);
    },
    setMergedWorktreeCleanupEnabled: (checked) => {
      probe(`archive-after-merge:${checked}`)();
      setMergedWorktreeCleanupEnabled(checked);
    },
  });
  if (locale() !== language) void showLocale(language);

  return (
    <View testID="fixture" class="self-start items-start bg-background px-4 pb-4 pt-28 text-foreground antialiased">
      {locale() === language ? (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <FinishedWorktreesSettings />
        </View>
      ) : null}
    </View>
  );
}
