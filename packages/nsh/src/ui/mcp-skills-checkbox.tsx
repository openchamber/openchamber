import { t } from "../lib/i18n";
import { SettingsCheckboxRow } from "./settings-section";

export type McpSkillsCheckboxProps = {
  onChanged: () => void;
  mcpSkillsSetting?: {
    enabled: boolean | null;
    save: (checked: boolean, onSaved: () => void) => Promise<void>;
  };
  testID?: string;
};

export function McpSkillsCheckbox(props: McpSkillsCheckboxProps) {
  return (
    <SettingsCheckboxRow
      testID={props.testID}
      settingsItem="skills.mcp"
      checked={props.mcpSkillsSetting?.enabled ?? false}
      disabled={props.mcpSkillsSetting?.enabled == null}
      onChange={(checked: boolean) => {
        void props.mcpSkillsSetting?.save(checked, props.onChanged);
      }}
      label={t("settings.skills.sidebar.mcpSkills")}
      info={t("settings.skills.sidebar.mcpSkillsInfo")}
    />
  );
}
