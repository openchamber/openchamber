import { effect, untracked, Text, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import type { SmallModelAvailability } from "@/stores/useSmallModelStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { SettingsInlineLink } from "./jev-access-note";
import { SettingsCheckboxRow, SETTINGS_HELPER_CLASS } from "./settings-section";

export type TranscriptCorrectionRowProps = {
  smallModel?: SmallModelAvailability;
  ensureSmallModel?: (directory?: string | null) => Promise<void>;
  testID?: string;
};

const openSmallModelSettings = () => {
  useUIStore.getState().requestSettingsJump("sessions", "sessions.small-model");
};

export function TranscriptCorrectionRow(props: TranscriptCorrectionRowProps = {}) {
  const enabled = select(useConfigStore, (state) => state.sttCorrectTranscript);

  effect(() => {
    const ensureSmallModel = props.ensureSmallModel;
    if (enabled() && ensureSmallModel) untracked(() => { void ensureSmallModel(null); });
  });

  return (
    <SettingsCheckboxRow
      testID={props.testID}
      checked={enabled()}
      onChange={(checked: boolean) => useConfigStore.getState().setSttCorrectTranscript(checked)}
      label={t("settings.voice.page.field.correctTranscript")}
      info={t("settings.voice.page.field.correctTranscriptInfo")}
      footer={enabled() ? (
        <View class={`flex-row flex-wrap items-baseline gap-x-[3px] ${SETTINGS_HELPER_CLASS}`}>
          {props.smallModel === "unavailable" ? (
            <Text class="shrink">{t("settings.voice.page.field.correctTranscriptUnavailable")}</Text>
          ) : null}
          <SettingsInlineLink testID={props.testID && `${props.testID}-model`} onClick={openSmallModelSettings}>
            {t("settings.voice.page.field.correctTranscriptModelLink")}
          </SettingsInlineLink>
        </View>
      ) : null}
    />
  );
}
