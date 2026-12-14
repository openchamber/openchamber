import { cleanup, computed, resource, Text, View } from "nsh";

import { trackerSettingsCopy } from "@/components/sections/integrations/trackerSettingsCopy";
import type { TrackerAPI, TrackerProviderId } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { SettingsFieldRow, SETTINGS_FIELDS_STACK_CLASS } from "./settings-section";
import { Switch } from "./switch";

export type TrackerSessionCommentsProps = {
  trackers: TrackerAPI;
  providerId: TrackerProviderId;
  provider: string;
  reportSettingsSaveState?: (state: "saved" | "error") => void;
  testID?: string;
};

type Preference = { enabled: boolean; saving: boolean };

export function TrackerSessionComments(props: TrackerSessionCommentsProps) {
  const preference = resource(
    () => ({ trackers: props.trackers, providerId: props.providerId }),
    async ({ trackers, providerId }): Promise<Preference | null> => {
      try {
        const { sessionComments } = await trackers.preferencesGet(providerId);
        return { enabled: sessionComments, saving: false };
      } catch {
        return null;
      }
    },
  );
  const current = () => preference.loading() ? undefined : preference();
  const loadFailed = computed(() => current() === null);
  const copy = () => trackerSettingsCopy(props.providerId).sessionComments;
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  let mounted = true;
  cleanup(() => { mounted = false; });

  const save = async (enabled: boolean) => {
    const previous = current();
    if (!previous || previous.saving) return;
    const pending = { enabled, saving: true };
    const { trackers, providerId, reportSettingsSaveState } = props;
    preference.mutate(pending);

    let result: Preference;
    let status: "saved" | "error";
    try {
      const { sessionComments } = await trackers.preferencesSet(providerId, { sessionComments: enabled });
      result = { enabled: sessionComments, saving: false };
      status = "saved";
    } catch {
      result = previous;
      status = "error";
    }

    if (mounted && current() === pending) {
      preference.mutate(result);
      reportSettingsSaveState?.(status);
    }
  };

  return () => loadFailed() ? (
    <Text testID={props.testID} class="text-xs text-muted-foreground">
      {t(copy().loadFailed, { provider: props.provider })}
    </Text>
  ) : (
    <View testID={props.testID} class={SETTINGS_FIELDS_STACK_CLASS}>
      <SettingsFieldRow
        label={t(copy().label, { provider: props.provider })}
        info={t(copy().info, { provider: props.provider })}
        settingsItem={`integrations.${props.providerId}.session-comments`}
        infoTestID={partID("info")}
        infoPopupTestID={partID("hint")}
      >
        <Switch
          testID={partID("switch")}
          checked={current()?.enabled === true}
          disabled={!current() || current()?.saving === true}
          onChange={(checked) => { void save(checked); }}
          label={t(copy().aria, { provider: props.provider })}
        />
      </SettingsFieldRow>
    </View>
  );
}
