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
      class="min-h-7 py-0"
      ariaLabel={t("settings.voice.page.field.correctTranscript")}
      label={
        <Text testID={props.testID && `${props.testID}-label`} class="me-0.5 shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal text-foreground">
          {t("settings.voice.page.field.correctTranscript")}
        </Text>
      }
      info={t("settings.voice.page.field.correctTranscriptInfo")}
      footer={enabled() ? (
        <View class={`-ms-0.5 flex-row flex-wrap items-baseline gap-x-[3px] ${SETTINGS_HELPER_CLASS}`}>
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
