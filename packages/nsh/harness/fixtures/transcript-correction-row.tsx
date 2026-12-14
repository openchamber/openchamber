import { host, platform, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { TranscriptCorrectionRow } from "../../src/ui/transcript-correction-row";
import { transcriptCorrectionRowStates, type TranscriptCorrectionRowState } from "../../src/ui/transcript-correction-row.states";
import { probe } from "../probe";

export function TranscriptCorrectionRowFixture() {
  const state: TranscriptCorrectionRowState = transcriptCorrectionRowStates.find(({ id }) => id === host.params.unit)
    ?? transcriptCorrectionRowStates[0];
  const localised = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then(localised.set);
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  useConfigStore.setState({
    sttCorrectTranscript: state.props.sttCorrectTranscript,
    setSttCorrectTranscript: (checked) => {
      probe(`correction:${checked}`)();
      useConfigStore.setState({ sttCorrectTranscript: checked });
    },
  });
  const requestSettingsJump = useUIStore.getState().requestSettingsJump;
  useUIStore.setState({
    settingsJumpRequest: null,
    requestSettingsJump: (page, itemId) => {
      requestSettingsJump(page, itemId);
      probe(`jump:${page}:${itemId}`)();
    },
  });

  const ensureSmallModel = async (directory?: string | null) => {
    probe(`ensure:${directory}`)();
  };

  return (
    <View testID="fixture" class="self-start items-start bg-background px-4 pb-4 pt-36 text-foreground antialiased">
      <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
        {localised() ? (
          <TranscriptCorrectionRow testID={state.id} smallModel={state.props.smallModel} ensureSmallModel={ensureSmallModel} />
        ) : null}
      </View>
    </View>
  );
}
