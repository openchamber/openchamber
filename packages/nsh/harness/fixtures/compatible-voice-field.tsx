import { host, platform, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { CompatibleVoiceField } from "../../src/ui/compatible-voice-field";
import type { CompatibleVoiceList } from "../../src/ui/compatible-voice-field";
import {
  compatibleVoiceFieldRows,
  retryResult,
  SAVED_VOICE,
  SHORT_VOICES,
  VOICE_FIELD_URL,
} from "../../src/ui/compatible-voice-field.states";
import type { CompatibleVoiceFieldState } from "../../src/ui/compatible-voice-field.states";
import { probe } from "../probe";

function VoiceCase({ state }: { state: CompatibleVoiceFieldState }) {
  const { id, result, width, direction } = state;
  const initial = result.kind === "listed" || result.kind === "failed" ? result
    : result.kind === "empty" ? { kind: "none" } as const : undefined;
  const list = signal<CompatibleVoiceList | undefined>(initial);
  const revision = signal(0);
  const committedUrl = signal(result.kind === "uncommitted" ? "" : VOICE_FIELD_URL);
  const publish = () => list.set({ kind: "listed", voices: SHORT_VOICES });
  const retry = (...args: unknown[]) => {
    if (result.kind !== "failed") return;
    probe(`${id}:retry:${JSON.stringify(args)}`)();
    const voices = retryResult(result.code);
    list.set(voices.length ? { kind: "listed", voices } : { kind: "none" });
  };
  if (host.params.state) {
    host.on("voice-field:read-started", () => revision.set(revision() + 1));
    host.on("voice-field:read-listed", publish);
    host.on("voice-field:edit-address", () => {
      useConfigStore.setState({ openaiCompatibleUrl: "https://another-voice-fixture.test/v1" });
      list.set(undefined);
    });
    host.on("voice-field:commit-address", () => committedUrl.set(useConfigStore.getState().openaiCompatibleUrl));
  }
  return (
    <View
      testID={`${id}-frame`}
      style={{ width, direction }}
      onFocusIn={result.kind === "late-on-focus" ? () => queueMicrotask(publish) : undefined}
      onFocusOut={result.kind === "late-on-blur" ? () => queueMicrotask(publish) : undefined}
    >
      <CompatibleVoiceField testID={id} committedUrl={committedUrl()} keyRevision={revision()} voiceList={list()} retryVoiceList={retry} />
    </View>
  );
}

export function CompatibleVoiceFieldFixture() {
  useConfigStore.setState({
    openaiCompatibleUrl: VOICE_FIELD_URL,
    openaiCompatibleVoice: SAVED_VOICE,
    setOpenaiCompatibleVoice: (voice) => {
      probe(`compatible-voice-field:voice:${voice}`)();
      useConfigStore.setState({ openaiCompatibleVoice: voice });
    },
  });
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const stateID = host.params.state;
  const rows = stateID
    ? compatibleVoiceFieldRows.map((row) => row.filter(({ id }) => id === `compatible-voice-field-${stateID}`)).filter((row) => row.length)
    : compatibleVoiceFieldRows;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {rows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map((state) => (
            <View class={stateID ? "" : "w-96 flex-row items-start justify-between"}>
              <VoiceCase state={state} />
              {!stateID && state.id === "compatible-voice-field-narrow" ? (
                <Button testID="compatible-voice-field-translate" size="sm" label={t("common.language.ukrainian")} onPress={() => void showLocale("uk")} />
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
