import { effect, untracked, Text, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import type { SmallModelAvailability } from "@/stores/useSmallModelStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { SettingsInlineLink } from "./jev-access-note";
import { SETTINGS_HELPER_CLASS } from "./settings-section";
import { VoiceToggle } from "./voice-controls";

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
    <View testID={props.testID}>
      <VoiceToggle
        testID={props.testID && `${props.testID}-checkbox`}
        infoTestID={props.testID && `${props.testID}-info`}
        checked={enabled()}
        onChange={(checked: boolean) => useConfigStore.getState().setSttCorrectTranscript(checked)}
        label={t("settings.voice.page.field.correctTranscript")}
        info={t("settings.voice.page.field.correctTranscriptInfo")}
      />
      {enabled() ? (
        <Text testID={props.testID && `${props.testID}-footer`} class={`${SETTINGS_HELPER_CLASS} ps-[22px]`}>
          {props.smallModel === "unavailable" ? `${t("settings.voice.page.field.correctTranscriptUnavailable")} ` : null}
          <SettingsInlineLink testID={props.testID && `${props.testID}-model`} textClass="" onClick={openSmallModelSettings}>
            {t("settings.voice.page.field.correctTranscriptModelLink")}
          </SettingsInlineLink>
        </Text>
      ) : null}
    </View>
  );
}
