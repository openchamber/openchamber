import { opencodeClient } from "@/lib/opencode/client";
import { reportSettingsSaveState } from "@/lib/persistence";
import { resource, signal } from "nsh";

import { t } from "../lib/i18n";
import { SettingsCheckboxRow } from "./settings-section";

export type SessionWarmingCheckboxProps = {
  initialWarming?: boolean | null;
  saveWarming?: (enabled: boolean) => Promise<void>;
  testID?: string;
};

export function SessionWarmingCheckbox(props: SessionWarmingCheckboxProps) {
  const initialWarming = props.initialWarming;
  const config = resource(async ({ signal: abort }) => {
    if (initialWarming !== undefined) return initialWarming;
    try {
      return Boolean((await opencodeClient.getConfig(null)).warming);
    } catch (error) {
      if (!abort.aborted) console.warn("[session-warming] failed to read config", error);
      return null;
    }
  }, { initialValue: initialWarming ?? null });
  const changed = signal<boolean | undefined>(undefined);
  const enabled = () => changed() ?? config();
  let latestWrite = 0;

  const change = async (next: boolean) => {
    const previous = enabled();
    if (previous === null) return;

    const write = ++latestWrite;
    changed.set(next);
    reportSettingsSaveState("saving");
    try {
      const saveWarming = props.saveWarming;
      if (!saveWarming) throw new Error("Session warming save is unavailable");
      await saveWarming(next);
      reportSettingsSaveState("saved");
      opencodeClient.clearConfigCache();
    } catch (error) {
      console.warn("[session-warming] failed to save", error);
      reportSettingsSaveState("error");
      if (write === latestWrite) changed.set(previous);
    }
  };

  return (
    <SettingsCheckboxRow
      testID={props.testID}
      settingsItem="sessions.warming"
      checked={enabled() ?? false}
      disabled={enabled() === null}
      onChange={(checked: boolean) => void change(checked)}
      label={t("settings.openchamber.defaults.field.sessionWarming")}
      info={t("settings.openchamber.defaults.field.sessionWarmingInfo")}
    />
  );
}
