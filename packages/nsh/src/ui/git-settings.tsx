import { effect, signal, untracked, View } from "nsh";

import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import {
  SettingsCheckboxRow,
  SettingsControlGroup,
  SettingsRadioGroup,
  SettingsRadioOption,
  SettingsSection,
  SETTINGS_OPTION_STACK_CLASS,
} from "./settings-section";

export type GitSettingsProps = {
  showGitignored?: boolean;
  setFilesViewShowGitignored?: (checked: boolean) => void;
  testID?: string;
};

const viewOptions = [
  { id: "flat", label: "settings.openchamber.git.option.flatList" },
  { id: "tree", label: "settings.openchamber.git.option.treeView" },
] as const;

export function GitSettings(props: GitSettingsProps = {}) {
  const isLoading = signal(true);
  const mode = () => useUIStore((state) => state.gitChangesViewMode);
  const gitmoji = () => useConfigStore((state) => state.settingsGitmojiEnabled);
  const id = (part: string) => props.testID && `${props.testID}-${part}`;

  effect(() => {
    const isCurrentRuntime = captureRuntimeInstance();
    let active = true;
    isLoading.set(true);

    const load = async () => {
      try {
        const settings = await loadDesktopSettings();
        if (!active || !isCurrentRuntime() || !settings) return;
        if (settings.gitmojiEnabled !== undefined) {
          useConfigStore.getState().setSettingsGitmojiEnabled(settings.gitmojiEnabled);
        }
        if (settings.gitChangesViewMode !== undefined) {
          useUIStore.getState().setGitChangesViewMode(settings.gitChangesViewMode);
        }
      } catch (error) {
        console.warn("Failed to load git settings:", error);
      } finally {
        if (active && isCurrentRuntime()) isLoading.set(false);
      }
    };
    void untracked(load);

    return () => { active = false; };
  });

  const changeGitmoji = async (checked: boolean) => {
    useConfigStore.getState().setSettingsGitmojiEnabled(checked);
    try {
      await updateDesktopSettings({ gitmojiEnabled: checked });
    } catch (error) {
      console.warn("Failed to save gitmoji setting:", error);
    }
  };

  const changeViewMode = (next: typeof viewOptions[number]["id"]) => {
    const state = useUIStore.getState();
    if (state.gitChangesViewMode === next) return;
    state.setGitChangesViewMode(next);
    void updateDesktopSettings({ gitChangesViewMode: next });
  };

  return () => isLoading() ? null : (
    <SettingsSection testID={props.testID} title={t("settings.openchamber.git.title")}>
      <View class={SETTINGS_OPTION_STACK_CLASS}>
        <SettingsControlGroup
          testID={id("changes-view")}
          settingsItem="git.changes-view"
          title={t("settings.openchamber.git.changesViewTitle")}
        >
          <SettingsRadioGroup testID={id("modes")} accessibilityLabel={t("settings.openchamber.git.changesViewAria")}>
            {viewOptions.map((option) => (
              <SettingsRadioOption
                testID={id(option.id)}
                controlTestID={id(`${option.id}-control`)}
                selected={mode() === option.id}
                onSelect={() => changeViewMode(option.id)}
                label={t(option.label)}
                ariaLabel={t("settings.openchamber.git.optionAria", { option: t(option.label) })}
              />
            ))}
          </SettingsRadioGroup>
        </SettingsControlGroup>
        <SettingsCheckboxRow
          testID={id("gitmoji")}
          controlTestID={id("gitmoji-control")}
          settingsItem="git.gitmoji"
          checked={gitmoji()}
          onChange={changeGitmoji}
          label={t("settings.openchamber.git.enableGitmoji")}
          ariaLabel={t("settings.openchamber.git.enableGitmojiAria")}
        />
        <SettingsCheckboxRow
          testID={id("gitignored")}
          controlTestID={id("gitignored-control")}
          settingsItem="git.gitignored-files"
          checked={props.showGitignored ?? false}
          onChange={(checked: boolean) => props.setFilesViewShowGitignored?.(checked)}
          label={t("settings.openchamber.git.showGitignored")}
          ariaLabel={t("settings.openchamber.git.showGitignoredAria")}
        />
      </View>
    </SettingsSection>
  );
}
