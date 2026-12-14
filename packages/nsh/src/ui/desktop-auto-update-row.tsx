import { computed, Text } from "nsh";

import { t } from "../lib/i18n";
import { SettingsFieldRow } from "./settings-section";
import { Switch } from "./switch";
import { toast } from "./toast";

export type DesktopAutoUpdateRowProps = {
  enabled: boolean;
  onEnabled?: () => void;
  autoUpdate?: boolean | null;
  update?: (next: boolean) => Promise<boolean>;
  testID?: string;
};

export function DesktopAutoUpdateRow(props: DesktopAutoUpdateRowProps) {
  const visible = computed(() => props.enabled && props.autoUpdate != null);
  const label = () => t("settings.openchamber.about.field.autoUpdate");

  const toggle = async (next: boolean) => {
    const onEnabled = props.onEnabled;
    const failureMessage = t("settings.openchamber.about.toast.autoUpdateNotSaved");
    const saved = await props.update?.(next);
    if (!saved) {
      toast.error(failureMessage);
      return;
    }
    if (next) onEnabled?.();
  };

  return () => visible() ? (
    <SettingsFieldRow
      label={<Text testID={props.testID ? `${props.testID}-label` : undefined}>{label()}</Text>}
      description={
        <Text testID={props.testID ? `${props.testID}-description` : undefined}>
          {t("settings.openchamber.about.field.autoUpdateDescription")}
        </Text>
      }
      alignEnd={false}
      controlClass="min-h-8 flex-wrap @xl:flex-initial"
    >
      <Switch
        testID={props.testID}
        checked={props.autoUpdate === true}
        onChange={(checked) => void toggle(checked)}
        label={label()}
      />
    </SettingsFieldRow>
  ) : null;
}
